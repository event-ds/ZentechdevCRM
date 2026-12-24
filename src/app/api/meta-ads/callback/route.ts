import { NextResponse, type NextRequest } from "next/server";

import { requireRole } from "@/lib/auth/account";
import { statesMatch } from "@/lib/meta-ads/graph";
import {
  exchangeCodeForLongLivedToken,
  fetchAdAccounts,
  metaRedirectUri,
  saveConnection,
} from "@/lib/meta-ads/server";
import { STATE_COOKIE, STATE_COOKIE_PATH } from "../connect/route";

// GET /api/meta-ads/callback — Facebook Login returns here with
// ?code&state. Exchanges the code server-side, stores the token
// encrypted, and lands back on /ads with a short status code only.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (status: string) => {
    const response = NextResponse.redirect(new URL(`/ads?meta=${status}`, origin));
    response.cookies.set(STATE_COOKIE, "", {
      path: STATE_COOKIE_PATH,
      maxAge: 0,
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
    });
    response.headers.set("Cache-Control", "no-store");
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
      metaRedirectUri(origin),
    );
    const accounts = await fetchAdAccounts(token);
    if (accounts.length === 0) return back("error-no-accounts");
    const { issue } = await saveConnection({
      accountId: ctx.accountId,
      userId: ctx.userId,
      token,
      expiresAt,
      accounts,
    });
    if (issue === "table") return back("setup-table");
    return back("connected");
  } catch (err) {
    console.error(
      "[meta-ads] callback failed:",
      err instanceof Error ? err.message : "unknown",
    );
    return back("error-connect");
  }
}
