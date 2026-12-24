import { randomBytes } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { buildInstagramOAuthUrl } from '@/lib/instagram/graph';
import {
  instagramCredentials,
  instagramRedirectUri,
} from '@/lib/instagram/server';

export const STATE_COOKIE = 'instagram_oauth_state';
export const STATE_COOKIE_PATH = '/api/instagram';

// GET /api/instagram/connect — start Unified Login (Facebook Login
// for Business; permissions/assets come from the config_id).
export async function GET(request: NextRequest) {
  try {
    await requireRole('admin');
  } catch (err) {
    return toErrorResponse(err);
  }
  const origin = request.nextUrl.origin;
  const creds = instagramCredentials();
  if (!creds) {
    return NextResponse.redirect(new URL('/instagram?ig=setup-env', origin));
  }
  const state = randomBytes(24).toString('hex');
  const response = NextResponse.redirect(
    buildInstagramOAuthUrl({
      appId: creds.appId,
      configId: creds.configId,
      redirectUri: instagramRedirectUri(origin),
      state,
    })
  );
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: origin.startsWith('https://'),
    path: STATE_COOKIE_PATH,
    maxAge: 600,
  });
  return response;
}
