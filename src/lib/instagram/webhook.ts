import crypto from "node:crypto";

import { parseAppSecretCandidates } from "./graph";

/**
 * Instagram webhook parsing + signature verification. Pure except for
 * the env-reading secret list — unit-tested in instagram.test.ts.
 *
 * Two event families arrive on the same endpoint:
 *   - `messaging` entries: DMs (text, echoes of our own sends,
 *     postbacks). Echoes must be ignored or we'd reply to ourselves.
 *   - `changes` with field `comments`: new comments, the trigger for
 *     Comment-to-DM private replies.
 */

export interface IgInboundMessageEvent {
  kind: "message";
  /** The business Instagram account id the event belongs to. */
  igUserId: string;
  senderId: string;
  recipientId: string;
  mid: string | null;
  text: string | null;
  messageType: string;
  isEcho: boolean;
  timestamp: number | null;
}

export interface IgCommentWebhookEvent {
  kind: "comment";
  igUserId: string;
  commentId: string;
  text: string;
  commenterId: string | null;
  commenterUsername: string | null;
  mediaId: string | null;
  parentId: string | null;
}

export type IgWebhookEvent = IgInboundMessageEvent | IgCommentWebhookEvent;

/** Stable dedupe key: message id for DMs, comment id for comments. */
export function dedupeKey(event: IgWebhookEvent): string {
  return event.kind === "message"
    ? `mid:${event.mid ?? `${event.senderId}:${event.timestamp ?? ""}`}`
    : `comment:${event.commentId}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asId(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/**
 * Parse a webhook body into the events we act on. Unknown shapes,
 * other `object` types, and fields we don't subscribe to (mentions,
 * story insights…) yield no events rather than throwing — the route
 * must always ack fast.
 */
export function parseInstagramWebhook(payload: unknown): IgWebhookEvent[] {
  const root = asRecord(payload);
  if (!root || root.object !== "instagram") return [];
  const entries = Array.isArray(root.entry) ? root.entry : [];
  const events: IgWebhookEvent[] = [];

  for (const rawEntry of entries) {
    const entry = asRecord(rawEntry);
    if (!entry) continue;
    const igUserId = asId(entry.id);
    if (!igUserId) continue;

    const messaging = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const rawItem of messaging) {
      const item = asRecord(rawItem);
      if (!item) continue;
      const senderId = asId(asRecord(item.sender)?.id);
      const recipientId = asId(asRecord(item.recipient)?.id);
      if (!senderId || !recipientId) continue;
      const message = asRecord(item.message);
      const postback = asRecord(item.postback);
      if (!message && !postback) continue; // read receipts, reactions…
      const attachments =
        message && Array.isArray(message.attachments)
          ? message.attachments
          : [];
      const firstAttachment = asRecord(attachments[0]);
      events.push({
        kind: "message",
        igUserId,
        senderId,
        recipientId,
        mid: asString(message?.mid) ?? asString(postback?.mid),
        text:
          asString(message?.text) ??
          asString(postback?.title) ??
          asString(postback?.payload),
        messageType: postback
          ? "postback"
          : (asString(firstAttachment?.type) ?? "text"),
        isEcho: message?.is_echo === true,
        timestamp: typeof item.timestamp === "number" ? item.timestamp : null,
      });
    }

    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const rawChange of changes) {
      const change = asRecord(rawChange);
      if (!change || change.field !== "comments") continue;
      const value = asRecord(change.value);
      if (!value) continue;
      const commentId = asId(value.id);
      if (!commentId) continue;
      const from = asRecord(value.from);
      const media = asRecord(value.media);
      events.push({
        kind: "comment",
        igUserId,
        commentId,
        text: asString(value.text) ?? "",
        commenterId: asId(from?.id),
        commenterUsername: asString(from?.username),
        mediaId: asId(media?.id),
        parentId: asId(value.parent_id),
      });
    }
  }
  return events;
}

/**
 * Candidate signing secrets, mirroring the WhatsApp/Meta Ads list
 * pattern: INSTAGRAM_APP_SECRET (the Instagram-app override, when
 * set) plus every comma-separated META_APP_SECRET entry. A request is
 * valid when its signature matches ANY candidate.
 */
export function instagramWebhookSecrets(): string[] {
  const raw = [
    process.env.INSTAGRAM_APP_SECRET ?? "",
    process.env.META_APP_SECRET ?? "",
  ].join(",");
  // Same tolerant parsing as token exchange (quotes/semicolons/
  // whitespace), plus raw entries as fallback.
  return [
    ...new Set([
      ...parseAppSecretCandidates(
        process.env.INSTAGRAM_APP_SECRET,
        process.env.META_APP_SECRET
      ),
      ...raw
        .split(/[,;\s]+/)
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter((s) => s.length > 0),
    ]),
  ];
}

function signatureMatches(
  rawBody: string,
  signatureHeader: string,
  secret: string
): boolean {
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verify `x-hub-signature-256` against the raw body. Fails closed:
 * no configured secret, no header, or no match all return false.
 * Every candidate is checked (no early exit) like the WhatsApp
 * verifier, so timing doesn't reveal which app signed.
 */
export function verifyInstagramSignature(
  rawBody: string,
  signatureHeader: string | null,
  secrets: readonly string[] = instagramWebhookSecrets()
): boolean {
  if (secrets.length === 0) return false;
  if (!signatureHeader?.startsWith("sha256=")) return false;
  let matched = false;
  for (const secret of secrets) {
    if (signatureMatches(rawBody, signatureHeader, secret)) matched = true;
  }
  return matched;
}
