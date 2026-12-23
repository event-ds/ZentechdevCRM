// ============================================================
// POST /api/auth/phone-login
//
// Public — no auth required. Lets a user sign in with the phone
// number they gave at signup plus their password, instead of
// their email. There is NO OTP: the phone number is unverified
// contact info stored in Supabase auth user metadata
// (`phone_number`, set at signup), and the password is the only
// credential actually checked.
//
// Security model
//   - The service-role key is used server-side only to find the
//     account(s) whose metadata phone matches. The matched email
//     is NEVER returned to the client.
//   - The password is verified by Supabase itself
//     (signInWithPassword against the matched email, with the
//     anon key, no session persistence). Only on success are the
//     session tokens returned; the client calls setSession.
//   - Every failure — unknown phone, wrong password, malformed
//     input — returns the same generic 401 after a minimum
//     delay, so the response does not reveal whether a phone
//     number is registered (no enumeration oracle).
//   - Rate limited per IP and per phone number (in-memory,
//     per-process — see src/lib/rate-limit.ts trade-offs).
//   - Phone numbers are not unique (unverified), so several
//     accounts can share one. We try each match (capped) and
//     only succeed if exactly one password check passes.
//   - Lookup scans auth users via the admin API. That is fine
//     at low volume; if the user base grows, move phone_number
//     into an indexed profile table instead of scanning.
// ============================================================

import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

import {
  checkRateLimit,
  getClientIp,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { parseInternationalPhone } from "@/lib/whatsapp/phone-utils";

const GENERIC_ERROR = "Invalid login credentials";
const MIN_FAILURE_MS = 600;
const MAX_MATCHES_TO_TRY = 5;
const MAX_USER_PAGES = 20;
const USERS_PER_PAGE = 1000;

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function fail(startedAt: number) {
  const elapsed = Date.now() - startedAt;
  if (elapsed < MIN_FAILURE_MS) {
    await new Promise((resolve) =>
      setTimeout(resolve, MIN_FAILURE_MS - elapsed),
    );
  }
  return json({ error: GENERIC_ERROR }, 401);
}

export async function POST(request: Request) {
  const startedAt = Date.now();

  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(
    `phone-login:ip:${ip}`,
    RATE_LIMITS.phoneLoginIp,
  );
  if (!ipLimit.success) return rateLimitResponse(ipLimit);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(startedAt);
  }

  const { phone, password } = (body ?? {}) as {
    phone?: unknown;
    password?: unknown;
  };
  if (
    typeof phone !== "string" ||
    typeof password !== "string" ||
    password.length === 0 ||
    password.length > 1024
  ) {
    return fail(startedAt);
  }

  const digits = parseInternationalPhone(phone);
  if (!digits) return fail(startedAt);
  const normalizedPhone = `+${digits}`;

  const phoneLimit = checkRateLimit(
    `phone-login:phone:${normalizedPhone}`,
    RATE_LIMITS.phoneLoginPhone,
  );
  if (!phoneLimit.success) return rateLimitResponse(phoneLimit);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    console.error("[phone-login] missing Supabase env vars");
    return json({ error: "Unable to sign in" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Find accounts whose signup phone matches. Emails stay on the
  // server; only session tokens ever leave this route.
  const matchedEmails: string[] = [];
  try {
    for (let page = 1; page <= MAX_USER_PAGES; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({
        page,
        perPage: USERS_PER_PAGE,
      });
      if (error) throw error;

      for (const user of data.users) {
        const stored = user.user_metadata?.phone_number;
        if (typeof stored !== "string" || !user.email) continue;
        const storedDigits = parseInternationalPhone(stored);
        if (storedDigits === digits) matchedEmails.push(user.email);
      }

      if (data.users.length < USERS_PER_PAGE) break;
      if (page === MAX_USER_PAGES) {
        console.error(
          "[phone-login] user scan hit page cap; phone lookup may miss accounts",
        );
      }
    }
  } catch (error) {
    console.error("[phone-login] user lookup failed:", error);
    return json({ error: "Unable to sign in" }, 500);
  }

  if (matchedEmails.length === 0) return fail(startedAt);

  // Verify the password with Supabase itself. If several accounts
  // share this (unverified) phone, require exactly one success so
  // we never guess which account the user meant.
  const verifier = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const sessions: { access_token: string; refresh_token: string }[] = [];
  for (const email of matchedEmails.slice(0, MAX_MATCHES_TO_TRY)) {
    const { data, error } = await verifier.auth.signInWithPassword({
      email,
      password,
    });
    if (!error && data.session) {
      sessions.push({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
    }
  }

  if (sessions.length !== 1) return fail(startedAt);

  return json(sessions[0], 200);
}
