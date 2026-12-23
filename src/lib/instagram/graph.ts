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
  "v27.0";

export const IG_GRAPH_BASE = `https://graph.facebook.com/${IG_GRAPH_VERSION}`;

/** Permissions the Unified Login configuration must grant. These are
 * configured in Meta App Dashboard, never sent as a scope parameter:
 * basic (assigned accounts/profile), manage_messages (DMs + comment
 * private replies), manage_comments (optional public ack reply). */
export const INSTAGRAM_SCOPES = [
  "instagram_basic",
  "instagram_manage_messages",
  "instagram_manage_comments",
] as const;

/** ZenTechDev WA CRM Unified Login configuration. config_id is not a
 * secret; META_INSTAGRAM_CONFIG_ID overrides it per deployment. */
export const DEFAULT_INSTAGRAM_CONFIG_ID = "1922487092084567";

export function resolveInstagramConfigId(
  envValue: string | undefined
): string {
  return envValue?.trim() || DEFAULT_INSTAGRAM_CONFIG_ID;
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
    response_type: "code",
    // Always offer both Instagram and Facebook sign-in choices.
    prompt: "login",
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
