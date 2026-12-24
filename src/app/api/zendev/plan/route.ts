import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { isPlanTier, normalizePlanTier } from '@/lib/plan-gate'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { ZENDEV_COOKIE_NAME, verifyZendevSession } from '@/lib/zendev/gate'
import {
  isPlanSwitchConfigured,
  verifyPlanSwitchCredentials,
} from '@/lib/zendev/plan-switch'

/**
 * /api/zendev/plan — current account's plan tier (Plan 1/2/3).
 *
 * No account list: the ZenDev tab of an account shows only THAT
 * account's plan. Switching is owner-only — on top of the CRM login
 * and the ZenDev session cookie, the request must carry the owner's
 * mobile number + dedicated plan-switch password, verified
 * server-side against PLAN_SWITCH_PASSWORD_SHA256 (see
 * src/lib/zendev/plan-switch.ts). Team members with the ZenDev
 * password still cannot switch. Writes go through the service role;
 * clients cannot change plan_tier themselves (migration 080).
 *
 * GET  -> { account_id, account_name, plan_tier, setup_pending,
 *           migration_pending, warning? }
 * POST { plan_tier, mobile, password }
 *      -> { account_id, from_tier, plan_tier, audit_logged }
 */

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/** Returns an error response, or the caller's account context. */
async function requireZendevAccount(request: NextRequest) {
  let ctx
  try {
    ctx = await requireRole('viewer')
  } catch (err) {
    return { denied: toErrorResponse(err), ctx: null }
  }
  const unlocked = await verifyZendevSession(
    request.cookies.get(ZENDEV_COOKIE_NAME)?.value,
  )
  if (!unlocked) {
    return {
      denied: NextResponse.json({ error: 'ZenDev locked' }, { status: 403 }),
      ctx: null,
    }
  }
  return { denied: null, ctx }
}

export async function GET(request: NextRequest) {
  const { denied, ctx } = await requireZendevAccount(request)
  if (denied || !ctx) return denied

  const admin = supabaseAdmin()
  const { data, error } = await admin
    .from('accounts')
    .select('id, name, plan_tier')
    .eq('id', ctx.accountId)
    .maybeSingle()

  // Migration 080 not applied yet: show Plan 1 default + flag it,
  // instead of failing with no state.
  if (error && /plan_tier/.test(error.message)) {
    return NextResponse.json({
      account_id: ctx.accountId,
      account_name: ctx.account.name,
      plan_tier: 1,
      setup_pending: !isPlanSwitchConfigured(),
      migration_pending: true,
      warning:
        'Database migration 080 (plan_tier) not applied yet — shown as Plan 1. Run migrations 079-084 in Supabase SQL Editor, then switching works.',
    })
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!data) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 })
  }
  return NextResponse.json({
    account_id: data.id,
    account_name: data.name,
    plan_tier: normalizePlanTier(data.plan_tier),
    setup_pending: !isPlanSwitchConfigured(),
    migration_pending: false,
  })
}

export async function POST(request: NextRequest) {
  const { denied, ctx } = await requireZendevAccount(request)
  if (denied || !ctx) return denied

  // Bound online guessing of the owner password: 5 tries / 15 min
  // per user + IP.
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const limit = checkRateLimit(`plan-switch:${ctx.userId}:${ip}`, {
    limit: 5,
    windowMs: 15 * 60 * 1000,
  })
  if (!limit.success) return rateLimitResponse(limit)

  if (!isPlanSwitchConfigured()) {
    return NextResponse.json(
      {
        error:
          'Plan-switch setup pending: owner password hash not added in code yet. Generate it in the ZenDev setup box and give the hash to Jerry.',
        setup_pending: true,
      },
      { status: 503 },
    )
  }

  const body = await request.json().catch(() => null)
  const planTier = body?.plan_tier
  if (!isPlanTier(planTier)) {
    return NextResponse.json(
      { error: 'plan_tier must be 1, 2 or 3' },
      { status: 400 },
    )
  }
  const ok = await verifyPlanSwitchCredentials(body?.mobile, body?.password)
  if (!ok) {
    // Generic on purpose: never reveal which half failed.
    return NextResponse.json(
      { error: 'Owner mobile / password did not match. Plan not switched.' },
      { status: 403 },
    )
  }

  // Only the current account can be switched from its own ZenDev tab.
  const accountId = ctx.accountId
  const admin = supabaseAdmin()
  // Atomic switch + audit (migration 084). Fallback keeps switching
  // working before 084 is applied, with best-effort audit insert.
  const rpc = await admin.rpc('switch_account_plan_tier', {
    p_account_id: accountId,
    p_plan_tier: planTier,
    p_actor_user_id: ctx.userId,
  })
  if (!rpc.error) {
    const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data
    if (!row)
      return NextResponse.json({ error: 'Account not found' }, { status: 404 })
    return NextResponse.json({
      account_id: accountId,
      from_tier: normalizePlanTier(row.from_tier),
      plan_tier: normalizePlanTier(row.to_tier),
      audit_logged: true,
    })
  }
  const { data: current, error: curErr } = await admin
    .from('accounts')
    .select('id, plan_tier')
    .eq('id', accountId)
    .maybeSingle()
  if (curErr)
    return NextResponse.json(
      {
        error: /plan_tier/.test(curErr.message)
          ? 'Database migration 080 not applied yet — run migrations 079-084 in Supabase SQL Editor, then switch.'
          : curErr.message,
      },
      { status: 500 },
    )
  if (!current)
    return NextResponse.json({ error: 'Account not found' }, { status: 404 })
  const fromTier = normalizePlanTier(current.plan_tier)
  if (fromTier !== planTier) {
    const { error } = await admin
      .from('accounts')
      .update({ plan_tier: planTier })
      .eq('id', accountId)
    if (error)
      return NextResponse.json({ error: error.message }, { status: 500 })
  }
  let auditLogged = fromTier === planTier
  if (fromTier !== planTier) {
    const { error } = await admin.from('plan_tier_audit').insert({
      account_id: accountId,
      from_tier: fromTier,
      to_tier: planTier,
      actor_user_id: ctx.userId,
    })
    auditLogged = !error
  }
  return NextResponse.json({
    account_id: accountId,
    from_tier: fromTier,
    plan_tier: planTier,
    audit_logged: auditLogged,
  })
}
