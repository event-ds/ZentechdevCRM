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
  let actorUserId: string
  try {
    actorUserId = (await requireRole('viewer')).userId
  } catch (err) {
    return { denied: toErrorResponse(err), actorUserId: null }
  }
  const unlocked = await verifyZendevSession(
    request.cookies.get(ZENDEV_COOKIE_NAME)?.value,
  )
  if (!unlocked) {
    return {
      denied: NextResponse.json({ error: 'ZenDev locked' }, { status: 403 }),
      actorUserId: null,
    }
  }
  return { denied: null, actorUserId }
}

export async function GET(request: NextRequest) {
  const { denied } = await requireZendev(request)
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
  const { data: audit } = await admin
    .from('plan_tier_audit')
    .select('id, account_id, from_tier, to_tier, created_at')
    .order('created_at', { ascending: false })
    .limit(20)
  return NextResponse.json({
    audit: audit ?? [],
    accounts: (data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      plan_tier: normalizePlanTier(row.plan_tier),
    })),
  })
}

export async function POST(request: NextRequest) {
  const { denied, actorUserId } = await requireZendev(request)
  if (denied) return denied
  const body = await request.json().catch(() => null)
  const accountId = typeof body?.account_id === 'string' ? body.account_id : null
  const planTier = body?.plan_tier
  if (!accountId || !UUID_RE.test(accountId)) {
    return NextResponse.json({ error: 'account_id must be a UUID' }, { status: 400 })
  }
  if (!isPlanTier(planTier)) {
    return NextResponse.json({ error: 'plan_tier must be 1, 2 or 3' }, { status: 400 })
  }
  const admin = supabaseAdmin()
  // Atomic switch + audit (migration 084). Fallback keeps switching
  // working before 084 is applied, with best-effort audit insert.
  const rpc = await admin.rpc('switch_account_plan_tier', {
    p_account_id: accountId, p_plan_tier: planTier, p_actor_user_id: actorUserId,
  })
  if (!rpc.error) {
    const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data
    if (!row) return NextResponse.json({ error: 'Account not found' }, { status: 404 })
    return NextResponse.json({ account_id: accountId, from_tier: normalizePlanTier(row.from_tier), plan_tier: normalizePlanTier(row.to_tier), audit_logged: true })
  }
  const { data: current, error: curErr } = await admin.from('accounts').select('id, plan_tier').eq('id', accountId).maybeSingle()
  if (curErr) return NextResponse.json({ error: curErr.message }, { status: 500 })
  if (!current) return NextResponse.json({ error: 'Account not found' }, { status: 404 })
  const fromTier = normalizePlanTier(current.plan_tier)
  if (fromTier !== planTier) {
    const { error } = await admin.from('accounts').update({ plan_tier: planTier }).eq('id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }
  let auditLogged = fromTier === planTier
  if (fromTier !== planTier) {
    const { error } = await admin.from('plan_tier_audit').insert({ account_id: accountId, from_tier: fromTier, to_tier: planTier, actor_user_id: actorUserId })
    auditLogged = !error
  }
  return NextResponse.json({ account_id: accountId, from_tier: fromTier, plan_tier: planTier, audit_logged: auditLogged })
}
