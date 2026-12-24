import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { isPlanTier, normalizePlanTier } from '@/lib/plan-gate'
import { ZENDEV_COOKIE_NAME, verifyZendevSession } from '@/lib/zendev/gate'

/**
 * /api/zendev/plan — read/set an account's plan tier.
 *
 * ZenTechDev-only: requires a normal CRM login AND a valid ZenDev
 * session cookie (same double gate as /api/zendev/unlock; this
 * path is not in the middleware's gated prefixes, so the cookie is
 * verified here). Writes go through the service role — clients
 * cannot change plan_tier themselves (column privileges + trigger
 * in migration 080), and this route is the manual upgrade path.
 *
 * GET                      -> { accounts: [{ id, name, plan_tier }] }
 * GET ?account_id=<uuid>   -> { account_id, plan_tier }
 * POST { account_id, plan_tier } -> { account_id, plan_tier }
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/** Returns an error response, or null when the caller may proceed. */
async function requireZendev(request: NextRequest) {
  try {
    await requireRole('viewer')
  } catch (err) {
    return toErrorResponse(err)
  }
  const unlocked = await verifyZendevSession(
    request.cookies.get(ZENDEV_COOKIE_NAME)?.value,
  )
  if (!unlocked) {
    return NextResponse.json({ error: 'ZenDev locked' }, { status: 403 })
  }
  return null
}

export async function GET(request: NextRequest) {
  const denied = await requireZendev(request)
  if (denied) return denied

  const accountId = request.nextUrl.searchParams.get('account_id')
  const admin = supabaseAdmin()

  if (accountId !== null) {
    if (!UUID_RE.test(accountId)) {
      return NextResponse.json(
        { error: 'account_id must be a UUID' },
        { status: 400 },
      )
    }
    const { data, error } = await admin
      .from('accounts')
      .select('id, plan_tier')
      .eq('id', accountId)
      .maybeSingle()
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    if (!data) {
      return NextResponse.json({ error: 'Account not found' }, { status: 404 })
    }
    return NextResponse.json({
      account_id: data.id,
      plan_tier: normalizePlanTier(data.plan_tier),
    })
  }

  const { data, error } = await admin
    .from('accounts')
    .select('id, name, plan_tier')
    .order('created_at', { ascending: true })
    .limit(200)
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({
    accounts: (data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      plan_tier: normalizePlanTier(row.plan_tier),
    })),
  })
}

export async function POST(request: NextRequest) {
  const denied = await requireZendev(request)
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const accountId =
    typeof body?.account_id === 'string' ? body.account_id : null
  const planTier = body?.plan_tier

  if (!accountId || !UUID_RE.test(accountId)) {
    return NextResponse.json(
      { error: 'account_id must be a UUID' },
      { status: 400 },
    )
  }
  if (!isPlanTier(planTier)) {
    return NextResponse.json(
      { error: 'plan_tier must be 1, 2 or 3' },
      { status: 400 },
    )
  }

  const { data, error } = await supabaseAdmin()
    .from('accounts')
    .update({ plan_tier: planTier })
    .eq('id', accountId)
    .select('id, plan_tier')
    .maybeSingle()
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!data) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 })
  }
  return NextResponse.json({
    account_id: data.id,
    plan_tier: normalizePlanTier(data.plan_tier),
  })
}
