import { createClient as createAdminClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  SUPPORT_TEAM,
  canTransition,
  detectPriority,
  isInHumanQueue,
  isTicketStatus,
  routeTicket,
  statusAfterClientMessage,
  statusAfterTeamMessage,
  validateMessageBody,
  validateTicketCreate,
  type TicketStatus,
} from '@/lib/help/tickets'
import { normalizePlanTier } from '@/lib/plan-gate'
import { ZENDEV_COOKIE_NAME, verifyZendevSession } from '@/lib/zendev/gate'

/**
 * /api/help/tickets — support tickets for problems the AI help
 * chatbot already tried and failed to solve.
 *
 *   ai_attempted -> unresolved_escalated -> human_assigned -> resolved
 *
 * POST  { subject, message, lang?, ai_answer, unresolved: true }
 *       Create an escalated ticket. `ai_answer` (proof the chatbot
 *       tried) and `unresolved: true` are required — there is no
 *       path that skips the AI. (`ai_attempted: true` may replace
 *       ai_answer when the AI produced no answer.) Authenticated
 *       account member; account_id/plan_tier come from the caller's
 *       profile/account, never the payload.
 * GET   Own account's tickets (?status= filter, ?limit=).
 *       GET ?queue=1 with a valid ZenDev session cookie returns the
 *       cross-account human queue (unresolved_escalated +
 *       human_assigned) for ZenTechDev support in Muse.
 * PATCH { ticket_id, message }            — client adds a message
 *       (reopens a resolved ticket back to unresolved_escalated).
 *       { ticket_id, status: 'unresolved_escalated', unresolved: true }
 *                                           — client escalates an
 *                                             ai_attempted ticket.
 *       { ticket_id, status?, message? }  — team only (ZenDev
 *       session cookie): human takeover / hand back / resolve,
 *       and/or a team reply (replying to an escalated ticket is
 *       the takeover). Team writes go through the service role;
 *       clients have no UPDATE policy on support_tickets (081).
 *
 * Pure rules (priority, transitions, routing): src/lib/help/tickets.ts
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Single literal (not concatenated) so supabase-js can infer row types.
const TICKET_COLUMNS =
  'id, account_id, created_by, plan_tier, lang, subject, message, ai_answer, status, assigned_team, priority, resolved_at, created_at, updated_at'

/** Service-role client, or null when not configured (best-effort paths). */
function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createAdminClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function hasZendevSession(request: NextRequest): Promise<boolean> {
  return verifyZendevSession(request.cookies.get(ZENDEV_COOKIE_NAME)?.value)
}

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 })
}

export async function POST(request: NextRequest) {
  let ctx
  try {
    ctx = await requireRole('viewer')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return badRequest('Invalid JSON body')

  const check = validateTicketCreate(body)
  if (!check.ok) return badRequest(check.error)
  const { subject, message, lang, aiAnswer } = check.value

  // Plan tier snapshot from the account (080). If the column is not
  // there yet (migration not applied), fall back to Plan 1 rather
  // than blocking an escalation.
  let planTier = 1
  const { data: account } = await ctx.supabase
    .from('accounts')
    .select('plan_tier')
    .eq('id', ctx.accountId)
    .maybeSingle()
  if (account) planTier = normalizePlanTier(account.plan_tier)

  const { priority, categories } = detectPriority(subject, message)
  const routing = routeTicket({ priority, planTier })

  const { data: ticket, error } = await ctx.supabase
    .from('support_tickets')
    .insert({
      account_id: ctx.accountId,
      created_by: ctx.userId,
      plan_tier: planTier,
      lang,
      subject,
      message,
      ai_answer: aiAnswer,
      status: 'unresolved_escalated',
      assigned_team: routing.assignedTeam,
      priority,
    })
    .select(TICKET_COLUMNS)
    .single()
  if (error || !ticket) {
    return NextResponse.json(
      { error: error?.message ?? 'Could not create ticket' },
      { status: 500 },
    )
  }

  // Thread seed: the client's message (RLS allows sender='client').
  const { error: messageError } = await ctx.supabase
    .from('support_messages')
    .insert({
      ticket_id: ticket.id,
      account_id: ctx.accountId,
      sender: 'client',
      sender_user_id: ctx.userId,
      body: message,
    })
  if (messageError) {
    // Ticket row already carries subject/message/ai_answer, so the
    // escalation is not lost; surface the partial failure honestly.
    console.error('[help/tickets] seed message failed:', messageError)
  }

  // Best-effort, service-role only (RLS forbids client inserts):
  // the AI's attempted answer as a thread message, and a
  // confirmation notification for the creator. Notifications have
  // no client INSERT policy and type was pinned to
  // 'conversation_assigned' until 081 added 'support_ticket', so
  // any failure here is skipped gracefully — never block escalation.
  const admin = supabaseAdmin()
  if (admin) {
    if (aiAnswer) {
      const { error: aiMsgError } = await admin
        .from('support_messages')
        .insert({
          ticket_id: ticket.id,
          account_id: ctx.accountId,
          sender: 'ai',
          body: aiAnswer.slice(0, 5000),
        })
      if (aiMsgError) {
        console.error('[help/tickets] ai message failed:', aiMsgError)
      }
    }
    const { error: notifyError } = await admin.from('notifications').insert({
      account_id: ctx.accountId,
      user_id: ctx.userId,
      type: 'support_ticket',
      actor_user_id: ctx.userId,
      title: 'Support ticket escalated',
      body: `ZenTechDev support will take it from here: ${subject}`,
    })
    if (notifyError) {
      console.error('[help/tickets] notification skipped:', notifyError)
    }
  }

  return NextResponse.json(
    {
      ticket,
      queue: { team: routing.assignedTeam, lane: routing.lane, sla_hours: routing.slaHours },
      priority_categories: categories,
    },
    { status: 201 },
  )
}

export async function GET(request: NextRequest) {
  let ctx
  try {
    ctx = await requireRole('viewer')
  } catch (err) {
    return toErrorResponse(err)
  }

  const params = request.nextUrl.searchParams
  const limitRaw = Number(params.get('limit') ?? 50)
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100)
    : 50

  // Team queue: cross-account, ZenDev cookie + service role only.
  if (params.get('queue') === '1') {
    if (!(await hasZendevSession(request))) {
      return NextResponse.json({ error: 'ZenDev locked' }, { status: 403 })
    }
    const admin = supabaseAdmin()
    if (!admin) {
      return NextResponse.json(
        { error: 'Service role not configured' },
        { status: 503 },
      )
    }
    const { data, error } = await admin
      .from('support_tickets')
      .select(TICKET_COLUMNS)
      .eq('assigned_team', SUPPORT_TEAM)
      .in('status', ['unresolved_escalated', 'human_assigned'])
      .order('priority', { ascending: true }) // 'high' < 'normal'
      .order('created_at', { ascending: true })
      .limit(limit)
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ tickets: data ?? [] })
  }

  const statusParam = params.get('status')
  if (statusParam !== null && !isTicketStatus(statusParam)) {
    return badRequest(`status must be one of the ticket statuses`)
  }

  let query = ctx.supabase
    .from('support_tickets')
    .select(TICKET_COLUMNS)
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (statusParam) query = query.eq('status', statusParam)

  const { data, error } = await query
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ tickets: data ?? [] })
}

export async function PATCH(request: NextRequest) {
  let ctx
  try {
    ctx = await requireRole('viewer')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return badRequest('Invalid JSON body')

  const ticketId = typeof body.ticket_id === 'string' ? body.ticket_id : ''
  if (!UUID_RE.test(ticketId)) return badRequest('ticket_id must be a UUID')

  const requestedStatus =
    body.status === undefined ? null : body.status
  if (requestedStatus !== null && !isTicketStatus(requestedStatus)) {
    return badRequest('status must be one of the ticket statuses')
  }
  const messageBody =
    body.message === undefined ? null : validateMessageBody(body.message)
  if (body.message !== undefined && messageBody === null) {
    return badRequest('message is required (max 5000 characters)')
  }
  if (requestedStatus === null && messageBody === null) {
    return badRequest('Provide a status change and/or a message')
  }

  const isTeam = await hasZendevSession(request)

  // Load the ticket through the caller's RLS scope first; team
  // members acting on another account's ticket fall back to the
  // service role (their own login is just the double gate, as in
  // /api/zendev/plan).
  let { data: ticket } = await ctx.supabase
    .from('support_tickets')
    .select(TICKET_COLUMNS)
    .eq('id', ticketId)
    .maybeSingle()
  const admin = supabaseAdmin()
  if (!ticket && isTeam && admin) {
    const res = await admin
      .from('support_tickets')
      .select(TICKET_COLUMNS)
      .eq('id', ticketId)
      .maybeSingle()
    ticket = res.data
  }
  if (!ticket) {
    return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })
  }
  const current = ticket.status as TicketStatus
  const ownTicket = ticket.account_id === ctx.accountId

  // ---- Team path: takeover / hand back / resolve / team reply ----
  // (as_team disambiguates a team reply on a ticket in the team
  // member's own account; status changes are always team writes.)
  if (isTeam && (requestedStatus !== null || !ownTicket || body.as_team === true)) {
    if (!admin) {
      return NextResponse.json(
        { error: 'Service role not configured' },
        { status: 503 },
      )
    }
    let next: TicketStatus = current
    if (requestedStatus !== null) {
      if (!canTransition(current, requestedStatus, 'team')) {
        return badRequest(
          `Cannot move ticket from ${current} to ${requestedStatus}`,
        )
      }
      next = requestedStatus
    } else if (messageBody !== null) {
      // Team reply on an escalated ticket = human takeover.
      next = statusAfterTeamMessage(current)
    }

    if (messageBody !== null) {
      const { error: msgError } = await admin
        .from('support_messages')
        .insert({
          ticket_id: ticket.id,
          account_id: ticket.account_id,
          sender: 'team',
          sender_user_id: ctx.userId,
          body: messageBody,
        })
      if (msgError) {
        return NextResponse.json({ error: msgError.message }, { status: 500 })
      }
    }
    if (next !== current) {
      const { data: updated, error } = await admin
        .from('support_tickets')
        .update({
          status: next,
          resolved_at: next === 'resolved' ? new Date().toISOString() : null,
        })
        .eq('id', ticket.id)
        .select(TICKET_COLUMNS)
        .single()
      if (error || !updated) {
        return NextResponse.json(
          { error: error?.message ?? 'Could not update ticket' },
          { status: 500 },
        )
      }
      ticket = updated
    }
    return NextResponse.json({ ticket, in_human_queue: isInHumanQueue(next) })
  }

  // ---- Client path: own ticket only, message and/or escalation ----
  if (!ownTicket) {
    return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })
  }
  if (requestedStatus !== null) {
    const isEscalation =
      requestedStatus === 'unresolved_escalated' &&
      canTransition(current, requestedStatus, 'client')
    if (!isEscalation) {
      return NextResponse.json(
        {
          error:
            'Only ZenTechDev support can assign or resolve a ticket; clients can escalate an unresolved problem.',
        },
        { status: 403 },
      )
    }
    if (body.unresolved !== true) {
      return badRequest(
        'unresolved=true is required: tickets are only for problems the AI could not solve.',
      )
    }
  }

  if (messageBody !== null) {
    const { error: msgError } = await ctx.supabase
      .from('support_messages')
      .insert({
        ticket_id: ticket.id,
        account_id: ctx.accountId,
        sender: 'client',
        sender_user_id: ctx.userId,
        body: messageBody,
      })
    if (msgError) {
      return NextResponse.json({ error: msgError.message }, { status: 500 })
    }
  }

  // Status flip (escalate, or reopen on reply) is a service-role
  // write — clients have no UPDATE policy. Best-effort: the message
  // is recorded either way, and `status_applied` says the truth.
  const next =
    requestedStatus ??
    (messageBody !== null ? statusAfterClientMessage(current) : current)
  let statusApplied = next === current
  if (next !== current && admin) {
    const { data: updated, error } = await admin
      .from('support_tickets')
      .update({ status: next, resolved_at: null })
      .eq('id', ticket.id)
      .eq('account_id', ctx.accountId)
      .select(TICKET_COLUMNS)
      .single()
    if (!error && updated) {
      ticket = updated
      statusApplied = true
    } else {
      console.error('[help/tickets] client status flip failed:', error)
    }
  }

  return NextResponse.json({
    ticket,
    status_applied: statusApplied,
    in_human_queue: isInHumanQueue(statusApplied ? next : current),
  })
}
