import { NextResponse, type NextRequest } from 'next/server'

import { ZENDEV_COOKIE_NAME, verifyZendevSession } from '@/lib/zendev/gate'

/**
 * GET /api/zendev/status — { unlocked } for the caller's own cookie.
 * Lets the UI show lock state without probing a gated page.
 */
export async function GET(request: NextRequest) {
  const unlocked = await verifyZendevSession(
    request.cookies.get(ZENDEV_COOKIE_NAME)?.value,
  )
  return NextResponse.json({ unlocked })
}
