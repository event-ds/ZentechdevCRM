/**
 * Owner-only plan-switch gate.
 *
 * Switching an account's plan (Plan 1/2/3) in the ZenDev tab is
 * reserved for the ZenTechDev owner personally — not team members,
 * not clients. The switch form asks for the owner's mobile number
 * plus a dedicated password; both are verified server-side here.
 *
 * - Mobile: exact match against OWNER_MOBILE (a leading +91 / 91
 *   country code and spaces are tolerated, nothing else).
 * - Password: only its SHA-256 hex digest is stored, as the
 *   FALLBACK digest in this file (same pattern as the ZenDev gate —
 *   no Supabase/Vercel variables). The owner generates the digest
 *   in the ZenDev setup box (hashed in-browser, password never
 *   leaves the device) and only the digest is committed here.
 *   `PLAN_SWITCH_PASSWORD_SHA256` env, if ever set, overrides it.
 *   Until a digest is committed the gate fails closed and the UI
 *   shows "setup pending".
 *
 * Note a bare SHA-256 of a human password is offline-brute-forceable
 * if the digest leaks, so the password must be long/unguessable and
 * the route is rate-limited to bound online guessing.
 */

import { timingSafeEqual } from './gate';

/** Owner's mobile (calling number). Only this number may switch plans. */
export const OWNER_MOBILE = '7725057874';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/**
 * Owner plan-switch password digest, committed in code (hash only).
 * Empty until the owner runs the one-time setup in the ZenDev tab
 * and the generated digest is pasted here. Never put plaintext here.
 */
const FALLBACK_PASSWORD_SHA256 =
  '9a6d734802aac2125a5f9c9daebfef20fe1de15ee7f815203b6554e1b8c8fa39';

/** Configured password digest, or null when setup is still pending. */
export function planSwitchPasswordSha256(): string | null {
  const fromEnv = process.env.PLAN_SWITCH_PASSWORD_SHA256?.trim().toLowerCase();
  if (fromEnv) return SHA256_HEX_RE.test(fromEnv) ? fromEnv : null;
  return SHA256_HEX_RE.test(FALLBACK_PASSWORD_SHA256)
    ? FALLBACK_PASSWORD_SHA256
    : null;
}

export function isPlanSwitchConfigured(): boolean {
  return planSwitchPasswordSha256() !== null;
}

/** Strip spaces/dashes and an optional +91/91 prefix; digits only out. */
export function normalizeMobile(input: unknown): string {
  if (typeof input !== 'string') return '';
  let digits = input.replace(/[\s()-]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  return digits;
}

export function isOwnerMobile(input: unknown): boolean {
  return timingSafeEqual(normalizeMobile(input), OWNER_MOBILE);
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/**
 * True iff mobile is the owner's AND password matches the configured
 * digest. Always hashes (even on mobile mismatch) so timing does not
 * reveal which half failed. Fails closed when env is not set.
 */
export async function verifyPlanSwitchCredentials(
  mobile: unknown,
  password: unknown,
): Promise<boolean> {
  const expected = planSwitchPasswordSha256();
  if (!expected) return false;
  if (typeof password !== 'string' || password.length === 0) return false;
  const digest = await sha256Hex(password);
  const mobileOk = isOwnerMobile(mobile);
  const passwordOk = timingSafeEqual(digest, expected);
  return mobileOk && passwordOk;
}
