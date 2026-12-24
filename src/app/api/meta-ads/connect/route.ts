import { randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { buildOAuthUrl } from "@/lib/meta-ads/graph";
import { metaAppCredentials, metaRedirectUri } from "@/lib/meta-ads/server";

export const STATE_COOKIE = "meta_ads_oauth_state";
export const STATE_COOKIE_PATH = "/api/meta-ads";

// GET /api/meta-ads/connect — start Facebook Login (ads_read only).
export async function GET(request: NextRequest) {
  try {
    await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const origin = request.nextUrl.origin;
  const creds = metaAppCredentials();
  if (!creds) {
    return NextResponse.redirect(new URL("/ads?meta=setup-env", origin));
  }
  const state = randomBytes(24).toString("hex");
  const response = NextResponse.redirect(
    buildOAuthUrl({
      appId: creds.appId,
      redirectUri: metaRedirectUri(origin),
      state,
    }),
  );
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: STATE_COOKIE_PATH,
    maxAge: 600,
  });
  return response;
}
