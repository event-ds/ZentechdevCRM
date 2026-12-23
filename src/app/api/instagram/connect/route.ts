import { randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { buildInstagramOAuthUrl } from "@/lib/instagram/graph";
import {
  instagramCredentials,
  instagramRedirectUri,
} from "@/lib/instagram/server";

export const STATE_COOKIE = "instagram_oauth_state";

// GET /api/instagram/connect — start Instagram Login
// (instagram_business_basic + instagram_business_manage_messages).
export async function GET(request: NextRequest) {
  try {
    await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const origin = request.nextUrl.origin;
  const creds = instagramCredentials();
  if (!creds) {
    return NextResponse.redirect(new URL("/instagram?ig=setup-env", origin));
  }
  const state = randomBytes(24).toString("hex");
  const response = NextResponse.redirect(
    buildInstagramOAuthUrl({
      appId: creds.appId,
      redirectUri: instagramRedirectUri(origin),
      state,
    })
  );
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/api/instagram",
    maxAge: 600,
  });
  return response;
}
