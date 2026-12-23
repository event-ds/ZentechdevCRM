import { NextResponse, type NextRequest } from "next/server";

import { requireRole } from "@/lib/auth/account";
import { statesMatch } from "@/lib/instagram/graph";
import {
  InstagramError,
  exchangeCodeForLongLivedToken,
  fetchInstagramProfile,
  instagramRedirectUri,
  loadInstagramPageData,
  saveConnection,
  subscribeInstagramAccount,
} from "@/lib/instagram/server";
import { STATE_COOKIE } from "../connect/route";

// GET /api/instagram/callback — Unified Login returns here with
// ?code&state. Exchanges the code server-side for a system-user
// token, stores it encrypted, subscribes the account to webhooks,
// and lands back on /instagram with a
// short status code only (never a token or Graph payload).
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (status: string) => {
    const response = NextResponse.redirect(
      new URL(`/instagram?ig=${status}`, origin)
    );
    response.cookies.delete(STATE_COOKIE);
    return response;
  };

  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch {
    return back("error-auth");
  }

  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back("cancelled");
  const code = params.get("code");
  const expectedState = request.cookies.get(STATE_COOKIE)?.value;
  if (!code || !statesMatch(expectedState, params.get("state"))) {
    return back("error-state");
  }

  try {
    const { token, expiresAt } = await exchangeCodeForLongLivedToken(
      code,
      instagramRedirectUri(origin)
    );
    // Reconnects keep the same Instagram account when several are
    // shared; a first connect with several shared accounts errors
    // instead of guessing (share only the intended account).
    const existing = await loadInstagramPageData(ctx.accountId);
    const profile = await fetchInstagramProfile(
      token,
      existing.connection?.igUserId ?? null
    );
    // Per-account webhook subscription is required under Unified
    // Login. Best-effort: save the connection either way and flag
    // the failure so Reconnect can retry it.
    let subscribeError: string | null = null;
    try {
      await subscribeInstagramAccount(token, profile.igUserId);
    } catch (err) {
      subscribeError =
        err instanceof InstagramError ? err.code : "subscribe_failed";
      console.error("[instagram] subscribed_apps failed:", subscribeError);
    }
    const { issue } = await saveConnection({
      accountId: ctx.accountId,
      userId: ctx.userId,
      profile,
      token,
      expiresAt,
      lastError: subscribeError,
    });
    if (issue === "table") return back("setup-table");
    return back(subscribeError ? "connected-subscribe-failed" : "connected");
  } catch (err) {
    const codeName = err instanceof InstagramError ? err.code : "unknown";
    console.error("[instagram] callback failed:", codeName);
    return back(
      codeName === "ig_already_connected"
        ? "error-already-connected"
        : `error-connect-${codeName.replace(/[^a-z0-9_-]/gi, "")}`
    );
  }
}
