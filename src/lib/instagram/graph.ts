/**
 * Pure helpers for the Instagram API with Unified Login.
 * No secrets, no network — unit-tested in instagram.test.ts.
 *
 * Unified Login is Facebook Login for Business: the dashboard
 * configuration (config_id) fixes assets/permissions, consent can
 * start with Instagram or Facebook, the code exchanges for a
 * Business Integration System User token, and every call goes to
 * graph.facebook.com. No scope parameter is sent.
 */

export const IG_GRAPH_VERSION =
  process.env.INSTAGRAM_GRAPH_VERSION?.trim() ||
  process.env.META_GRAPH_VERSION?.trim() ||
  'v27.0';

export const IG_GRAPH_BASE = `https://graph.facebook.com/${IG_GRAPH_VERSION}`;

/** Permissions the Unified Login configuration must grant. These are
 * configured in Meta App Dashboard, never sent as a scope parameter:
 * basic (assigned accounts/profile), manage_messages (DMs + comment
 * private replies), manage_comments (optional public ack reply). */
export const INSTAGRAM_SCOPES = [
  'instagram_basic',
  'instagram_manage_messages',
  'instagram_manage_comments',
] as const;

/** ZenTechDev WA CRM Unified Login configuration. config_id is not a
 * secret; META_INSTAGRAM_CONFIG_ID overrides it per deployment. */
export const DEFAULT_INSTAGRAM_CONFIG_ID = '1922487092084567';

export function resolveInstagramConfigId(envValue: string | undefined): string {
  return cleanMetaId(envValue) || DEFAULT_INSTAGRAM_CONFIG_ID;
}

/** Env values pasted into Vercel often carry quotes, newlines, BOM or
 * zero-width chars. Extract the longest digit run (app/config ids). */
export function cleanMetaId(raw: string | undefined): string | undefined {
  const runs = (raw ?? '').match(/\d+/g);
  return runs?.sort((a, b) => b.length - a.length)[0];
}

/**
 * All plausible app-secret candidates from an env value: comma /
 * semicolon / whitespace separated, quotes and labels stripped.
 * Only exact 32-hex tokens count (a pasted EAA access token never
 * yields a candidate). Order preserved, deduped.
 */
export function parseAppSecretCandidates(
  ...rawValues: (string | undefined)[]
): string[] {
  const out: string[] = [];
  for (const raw of rawValues) {
    for (const token of (raw ?? '').split(/[,;\s]+/)) {
      const cleaned = token.replace(/^[^0-9a-fA-F]+|[^0-9a-fA-F]+$/g, '');
      const candidates =
        cleaned.length <= 40 ? (cleaned.match(/[0-9a-fA-F]{32}/g) ?? []) : [];
      for (const c of candidates) {
        const lower = c.toLowerCase();
        if (!out.includes(lower)) out.push(lower);
      }
    }
  }
  return out;
}

/** Sanitized Graph error message slug for diagnostics: words only,
 * no digits, urls, or long token-like strings. */
export function sanitizeGraphMessage(message: unknown): string {
  if (typeof message !== 'string') return '';
  return message
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[a-z0-9_-]{20,}/g, ' ')
    .replace(/[^a-z ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 7)
    .join('_')
    .slice(0, 56);
}

export function buildInstagramOAuthUrl(opts: {
  appId: string;
  configId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.appId,
    config_id: opts.configId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    // Always offer both Instagram and Facebook sign-in choices.
    prompt: 'login',
    state: opts.state,
  });
  return `https://www.facebook.com/dialog/oauth?${params}`;
}

export interface AssignedInstagramAccount {
  id: string;
  username: string | null;
}

/**
 * Pick the account to connect from /me/assigned_instagram_accounts.
 * One shared account connects directly; with several, only an exact
 * match with the already-connected account is safe to auto-select.
 */
export function selectAssignedInstagramAccount(
  accounts: AssignedInstagramAccount[],
  preferredIgUserId?: string | null
): AssignedInstagramAccount | null {
  if (preferredIgUserId) {
    const match = accounts.find((a) => a.id === preferredIgUserId);
    if (match) return match;
  }
  return accounts.length === 1 ? accounts[0] : null;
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

/** Meta error 100 / subcode 36009: the single-use OAuth code was
 * already exchanged — the signature of a duplicate callback
 * invocation racing the one that connected the account. */
export function isAuthorizationCodeUsedError(code: string): boolean {
  return /36009|authorization_code_has_been_used|code_used/.test(code);
}

/** A connection saved moments ago means a duplicate callback is
 * looking at the winner's result, not a real failure. */
export function isRecentlySynced(
  lastSyncedAt: string | null,
  nowMs: number,
  windowMs = 15 * 60 * 1000
): boolean {
  if (!lastSyncedAt) return false;
  const t = Date.parse(lastSyncedAt);
  return Number.isFinite(t) && nowMs - t >= 0 && nowMs - t <= windowMs;
}

export interface IgSendPayload {
  recipient: { id: string } | { comment_id: string };
  message:
    | { text: string }
    | {
        attachment: {
          type: 'template';
          payload: {
            template_type: 'button';
            text: string;
            buttons: { type: 'web_url'; url: string; title: string }[];
          };
        };
      };
}

function messageBody(
  text: string,
  button?: { title: string; url: string } | null
): IgSendPayload['message'] {
  if (button?.title && button?.url) {
    return {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text,
          buttons: [{ type: 'web_url', url: button.url, title: button.title }],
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

/** A real IG username/name, or null. Numeric-only values are IGSIDs
 * that leaked into a name field — never display those to clients. */
export function cleanIgLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().replace(/^@/, '');
  if (!v || /^\d+$/.test(v)) return null;
  return v;
}

/** What the inbox shows for a person: @username, else their name,
 * else a neutral label. The numeric IGSID is never shown. */
export function igContactDisplayName(contact: {
  username?: string | null;
  name?: string | null;
}): string {
  const username = cleanIgLabel(contact.username);
  if (username) return `@${username}`;
  return cleanIgLabel(contact.name) ?? 'Instagram user';
}

export interface IgContactProfile {
  username: string | null;
  name: string | null;
  profilePic: string | null;
}

/** Parse GET /{igsid}?fields=name,username,profile_pic. */
export function parseIgContactProfile(
  body: Record<string, unknown>
): IgContactProfile {
  return {
    username: cleanIgLabel(body.username),
    name: cleanIgLabel(body.name),
    profilePic:
      typeof body.profile_pic === 'string' &&
      body.profile_pic.startsWith('https://')
        ? body.profile_pic
        : null,
  };
}
