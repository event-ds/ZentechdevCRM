/**
 * ZenDev gate — a second, shared-password lock on top of the normal
 * Supabase session for the agency-only surfaces (Automations, Flows,
 * Agents). Clients keep their CRM login; only someone who also knows
 * the ZenDev password can open those pages or mutate those APIs.
 *
 * Edge-compatible by design: WebCrypto (`crypto.subtle`) only, no
 * `node:crypto`, so `src/middleware.ts` can import this module.
 *
 * Password: only its SHA-256 hex digest lives here / in env
 * (`ZENDEV_PASSWORD_SHA256`) — never the plaintext. The fallback
 * digest below is the built-in ZenDev password; set the env var to
 * rotate it without a code change. Note a bare SHA-256 of a human
 * password is offline-brute-forceable if this source leaks, so the
 * password itself needs to be long/unguessable and the unlock route
 * is rate-limited + delayed to bound online guessing.
 *
 * Session: stateless `<exp>.<hmacHex>` cookie, HMAC-SHA256 over
 * `zendev:<exp>`, keyed by `ENCRYPTION_KEY`. IMPORTANT: if
 * `ENCRYPTION_KEY` is unset the key falls back to the (public, in
 * source) password digest, which would let anyone forge a session —
 * production MUST set `ENCRYPTION_KEY` (it is already required for
 * WhatsApp credential encryption). Rotating `ENCRYPTION_KEY` or the
 * ZenDev password digest invalidates outstanding sessions only via
 * the key change; password rotation alone does not revoke cookies
 * already issued (they expire within 12h).
 */

export const ZENDEV_COOKIE_NAME = 'zendev_session';

/** 12 hours, in seconds (cookie maxAge) and ms (token expiry). */
export const ZENDEV_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

const FALLBACK_PASSWORD_SHA256 =
  '9a6d734802aac2125a5f9c9daebfef20fe1de15ee7f815203b6554e1b8c8fa39';

const GATED_PAGE_PREFIXES = [
  '/automations',
  '/flows',
  '/agents',
  '/zendev/api-keys',
  '/zendev/instagram',
] as const;
// API-key management is team-only for EVERY method (even GET lists keys).
// Instagram connect/disconnect is team-only (ZenTechDev sets it up
// for clients); the OAuth callback stays ungated for Meta's redirect.
const ALWAYS_GATED_API_PREFIXES = [
  '/api/zendev/plan',
  '/api/account/api-keys',
  '/api/instagram/connect',
  '/api/instagram/disconnect',
] as const;
// /api/ai/draft + autoreply stay client-usable (inbox AI assist); only
// agent configuration surfaces are team-only.
const GATED_API_PREFIXES = [
  '/api/automations',
  '/api/flows',
  '/api/ai/config',
  '/api/ai/knowledge',
  '/api/ai/playground',
  '/api/ai/test',
] as const;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function expectedPasswordSha256(): string {
  const fromEnv = process.env.ZENDEV_PASSWORD_SHA256?.trim().toLowerCase();
  // A malformed (non-empty) env value is used as-is and simply never
  // matches — fail closed rather than silently reverting to the
  // built-in password the operator meant to replace.
  return fromEnv || FALLBACK_PASSWORD_SHA256;
}

function sessionKeyMaterial(): string {
  return process.env.ENCRYPTION_KEY?.trim() || FALLBACK_PASSWORD_SHA256;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

/** Constant-time string comparison (length difference folded in). */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input)
  );
  return toHex(digest);
}

async function hmacHex(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(sessionKeyMaterial()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  );
  return toHex(sig);
}

/** True iff `password` hashes to the configured ZenDev digest. */
export async function verifyZendevPassword(
  password: unknown
): Promise<boolean> {
  if (typeof password !== 'string' || password.length === 0) return false;
  const digest = await sha256Hex(password);
  return timingSafeEqual(digest, expectedPasswordSha256());
}

/** Mint a session token expiring 12h from `nowMs` (default: now). */
export async function createZendevSession(
  nowMs: number = Date.now()
): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + ZENDEV_SESSION_MAX_AGE_SECONDS;
  const sig = await hmacHex(`zendev:${exp}`);
  return `${exp}.${sig}`;
}

/** True iff `token` is a well-formed, unexpired, correctly signed session. */
export async function verifyZendevSession(
  token: string | null | undefined,
  nowMs: number = Date.now()
): Promise<boolean> {
  if (!token) return false;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return false;

  const expRaw = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(expRaw)) return false;

  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp) || exp * 1000 <= nowMs) return false;

  const expectedSig = await hmacHex(`zendev:${exp}`);
  return timingSafeEqual(sig, expectedSig);
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Whether this request needs a valid ZenDev session.
 *
 * Pages (`/automations`, `/flows`, `/agents`) are gated for every
 * method. Their APIs are gated only for mutating methods — GETs stay
 * open so the client inbox/dashboard keep reading automation/flow/AI
 * state. Internal routes are excluded: `…/cron` endpoints carry
 * their own `AUTOMATION_CRON_SECRET` check, and `…/engine` is the
 * role-gated manual trigger; gating either would break scheduled /
 * programmatic runs that have no browser cookie.
 */
export function isZendevGatedPath(pathname: string, method: string): boolean {
  if (GATED_PAGE_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) {
    return true;
  }

  if (
    ALWAYS_GATED_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))
  ) {
    return true;
  }
  if (!GATED_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) {
    return false;
  }
  if (!MUTATING_METHODS.has(method.toUpperCase())) return false;
  if (pathname.includes('/cron') || pathname.includes('/engine')) return false;
  return true;
}
