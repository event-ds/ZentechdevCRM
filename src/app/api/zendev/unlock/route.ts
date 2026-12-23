import { NextResponse, type NextRequest } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit'
import {
  ZENDEV_COOKIE_NAME,
  ZENDEV_SESSION_MAX_AGE_SECONDS,
  createZendevSession,
  verifyZendevPassword,
} from '@/lib/zendev/gate'

/**
 * POST /api/zendev/unlock  { password }
 *
 * Exchanges the ZenDev password for a 12h httpOnly session cookie
 * (see src/lib/zendev/gate.ts). Requires a normal CRM login first —
 * the ZenDev lock is a second factor on agency surfaces, not a
 * standalone login — and is rate-limited per IP (5 / 15 min, counting
 * successes too) with a minimum response delay on failure, so online
 * guessing is slow and failures reveal nothing beyond "no".
 */
const MIN_FAILURE_DELAY_MS = 500
const MAX_PASSWORD_LENGTH = 256

export async function POST(request: NextRequest) {
  const startedAt = Date.now()

  const limit = checkRateLimit(`zendev-unlock:${getClientIp(request)}`, {
    limit: 5,
    windowMs: 15 * 60_000,
  })
  if (!limit.success) return rateLimitResponse(limit)

  try {
    await requireRole('viewer')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  const password =
    typeof body?.password === 'string' &&
    body.password.length <= MAX_PASSWORD_LENGTH
      ? body.password
      : null

  if (password === null || !(await verifyZendevPassword(password))) {
    const elapsed = Date.now() - startedAt
    if (elapsed < MIN_FAILURE_DELAY_MS) {
      await new Promise((resolve) =>
        setTimeout(resolve, MIN_FAILURE_DELAY_MS - elapsed),
      )
    }
    return NextResponse.json({ error: 'Invalid password' }, { status: 401 })
  }

  const response = NextResponse.json({ unlocked: true })
  response.cookies.set(ZENDEV_COOKIE_NAME, await createZendevSession(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: ZENDEV_SESSION_MAX_AGE_SECONDS,
  })
  return response
}
