/**
 * Pure helpers for the Instagram API with Instagram Login.
 * No secrets, no network — unit-tested in instagram.test.ts.
 *
 * Instagram Login is the MVP route (see the Instagram DM plan):
 * no Facebook Page / Business portfolio required, tokens are
 * long-lived (~60 days) and refreshable, and every call goes to
 * graph.instagram.com instead of graph.facebook.com.
 */

export const IG_GRAPH_VERSION =
  process.env.INSTAGRAM_GRAPH_VERSION?.trim() ||
  process.env.META_GRAPH_VERSION?.trim() ||
  process.env.META_API_VERSION?.trim() ||
  "v23.0";

export const IG_GRAPH_BASE = `https://graph.instagram.com/${IG_GRAPH_VERSION}`;

/** Least-privilege scopes: profile/basic + messaging (incl. comment
 * private replies). Never request content publishing here. */
export const INSTAGRAM_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
] as const;

export function buildInstagramOAuthUrl(opts: {
  appId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.appId,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: INSTAGRAM_SCOPES.join(","),
    state: opts.state,
  });
  return `https://www.instagram.com/oauth/authorize?${params}`;
}

/** Constant-time-ish OAuth state comparison (lengths checked first). */
export function statesMatch(
  expected: string | undefined,
  actual: string | null
): boolean {
  if (!expected || !actual || expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

export interface IgSendPayload {
  recipient: { id: string } | { comment_id: string };
  message:
    | { text: string }
    | {
        attachment: {
          type: "template";
          payload: {
            template_type: "button";
            text: string;
            buttons: { type: "web_url"; url: string; title: string }[];
          };
        };
      };
}

function messageBody(
  text: string,
  button?: { title: string; url: string } | null
): IgSendPayload["message"] {
  if (button?.title && button?.url) {
    return {
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text,
          buttons: [{ type: "web_url", url: button.url, title: button.title }],
        },
      },
    };
  }
  return { text };
}

/** DM reply to a person (IGSID). Only valid inside the 24h window. */
export function buildTextMessagePayload(
  recipientId: string,
  text: string,
  button?: { title: string; url: string } | null
): IgSendPayload {
  return { recipient: { id: recipientId }, message: messageBody(text, button) };
}

/**
 * Comment private reply: exactly one per comment, within 7 days of
 * the comment. Addressed by comment_id, not by the commenter's id.
 */
export function buildPrivateReplyPayload(
  commentId: string,
  text: string,
  button?: { title: string; url: string } | null
): IgSendPayload {
  return {
    recipient: { comment_id: commentId },
    message: messageBody(text, button),
  };
}

/** True when the 24-hour messaging window is still open. */
export function isWindowOpen(
  windowExpiresAt: string | null,
  now: Date = new Date()
): boolean {
  if (!windowExpiresAt) return false;
  const expiry = Date.parse(windowExpiresAt);
  return Number.isFinite(expiry) && expiry > now.getTime();
}

/** Window expiry for an inbound message received at `at`. */
export function windowExpiryFrom(at: Date): string {
  return new Date(at.getTime() + 24 * 60 * 60 * 1000).toISOString();
}
