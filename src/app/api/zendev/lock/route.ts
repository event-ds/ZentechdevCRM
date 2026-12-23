import { NextResponse } from 'next/server'

import { ZENDEV_COOKIE_NAME } from '@/lib/zendev/gate'

/**
 * POST /api/zendev/lock — clear the ZenDev session cookie.
 * No auth needed: locking only ever removes access.
 */
export async function POST() {
  const response = NextResponse.json({ unlocked: false })
  response.cookies.set(ZENDEV_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  })
  return response
}
