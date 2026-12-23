import { NextResponse, type NextRequest } from "next/server";

import { requireRole } from "@/lib/auth/account";
import { statesMatch } from "@/lib/instagram/graph";
import {
  InstagramError,
  exchangeCodeForLongLivedToken,
  fetchInstagramProfile,
  instagramRedirectUri,
  saveConnection,
} from "@/lib/instagram/server";
import { STATE_COOKIE } from "../connect/route";

// GET /api/instagram/callback — Instagram Login returns here with
// ?code&state. Exchanges the code server-side for a long-lived
// token, stores it encrypted, and lands back on /instagram with a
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
    const { token, expiresAt, igUserId } = await exchangeCodeForLongLivedToken(
      code,
      instagramRedirectUri(origin)
    );
    const profile = await fetchInstagramProfile(token, igUserId);
    const { issue } = await saveConnection({
      accountId: ctx.accountId,
      userId: ctx.userId,
      profile,
      token,
      expiresAt,
    });
    if (issue === "table") return back("setup-table");
    return back("connected");
  } catch (err) {
    const codeName = err instanceof InstagramError ? err.code : "unknown";
    console.error("[instagram] callback failed:", codeName);
    return back(
      codeName === "ig_already_connected"
        ? "error-already-connected"
        : "error-connect"
    );
  }
}
