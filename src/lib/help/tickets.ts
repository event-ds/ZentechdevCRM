/**
 * Support tickets — pure logic (no I/O).
 *
 * Tickets exist ONLY for problems the AI help chatbot already tried
 * to solve and could not. There is no "open a ticket" path that
 * skips the chatbot: creation requires proof of an AI attempt
 * (`ai_answer`) plus an explicit `unresolved` flag from the client
 * ("still not solved"). Flow:
 *
 *   ai_attempted -> unresolved_escalated -> human_assigned -> resolved
 *                        ^                        |               |
 *                        +---- hand back ---------+               |
 *                        +--------- client replies again ---------+
 *
 * `ai_attempted` is the pre-escalation state (chatbot answered, not
 * yet confirmed unresolved); tickets are normally created directly
 * in `unresolved_escalated`. The human queue is the ZenTechDev
 * support team working in Muse — takeover (`human_assigned`) is
 * only possible after escalation, and only by the team.
 *
 * DB mirror: supabase/migrations/081_support_tickets.sql
 * API:       src/app/api/help/tickets/route.ts
 */

export const SUPPORT_TEAM = 'zentechdev-support-muse' as const

export type TicketStatus =
  | 'ai_attempted'
  | 'unresolved_escalated'
  | 'human_assigned'
  | 'resolved'

export const TICKET_STATUSES: readonly TicketStatus[] = [
  'ai_attempted',
  'unresolved_escalated',
  'human_assigned',
  'resolved',
]

export type TicketPriority = 'normal' | 'high'
export type TicketSender = 'client' | 'ai' | 'team'
export type TicketActor = 'client' | 'ai' | 'team'

export function isTicketStatus(value: unknown): value is TicketStatus {
  return (
    typeof value === 'string' &&
    (TICKET_STATUSES as readonly string[]).includes(value)
  )
}

// ------------------------------------------------------------------
// Escalation gate — a ticket may only be created after the AI tried
// and the client says it is still unresolved.
// ------------------------------------------------------------------

export interface EscalationInput {
  /** The chatbot's attempted answer, if it produced one. */
  aiAnswer?: unknown
  /** Client explicitly confirmed the problem is still unresolved. */
  unresolved?: unknown
  /** Chatbot was invoked (covers AI timeout / no answer produced). */
  aiAttempted?: unknown
}

export type EscalationCheck =
  | { ok: true; aiAnswer: string | null }
  | { ok: false; error: string }

export function checkEscalation(input: EscalationInput): EscalationCheck {
  if (input.unresolved !== true) {
    return {
      ok: false,
      error:
        'Tickets are only for unresolved problems: ask the AI assistant first, then escalate with unresolved=true if it could not solve it.',
    }
  }
  const aiAnswer =
    typeof input.aiAnswer === 'string' && input.aiAnswer.trim().length > 0
      ? input.aiAnswer.trim()
      : null
  if (!aiAnswer && input.aiAttempted !== true) {
    return {
      ok: false,
      error:
        'ai_answer is required: a ticket can only be escalated after the AI assistant has tried to solve the problem.',
    }
  }
  return { ok: true, aiAnswer }
}

// ------------------------------------------------------------------
// Priority detection — urgent / payment / outage keywords, English
// and Hinglish (Roman Hindi), as clients actually type them.
// ------------------------------------------------------------------

export type PriorityCategory = 'urgent' | 'payment' | 'outage'

const PRIORITY_KEYWORDS: Record<PriorityCategory, readonly string[]> = {
  urgent: [
    'urgent',
    'asap',
    'emergency',
    'immediately',
    'right now',
    'jaldi',
    'turant',
    'foran',
    'abhi ke abhi',
    'bahut urgent',
    'bohot urgent',
  ],
  payment: [
    'payment',
    'paid',
    'refund',
    'charged',
    'billing',
    'invoice',
    'upi',
    'paisa',
    'paise',
    'payment nahi',
    'payment fail',
    'payment failed',
    'paisa kat gaya',
    'paise kat gaye',
    'double charge',
  ],
  outage: [
    'down',
    'not working',
    'stopped working',
    'crash',
    'crashed',
    'error aa raha',
    'kaam nahi kar raha',
    'kaam nahi kar rahi',
    'chal nahi raha',
    'chal nahi rahi',
    'band ho gaya',
    'band hai',
    'login nahi ho raha',
    'message nahi ja raha',
    'messages not sending',
    'not sending',
    'bhej nahi pa raha',
    'bhej nahi pa rahi',
    'reply nahi aa raha',
  ],
}

function normalizeForMatch(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `
}

export interface PriorityResult {
  priority: TicketPriority
  categories: PriorityCategory[]
  /** Keywords that matched, for logging / queue display. */
  matched: string[]
}

/**
 * Word-boundary keyword scan over subject + message. Padding the
 * normalized text with spaces makes phrase matching boundary-safe,
 * so "download" does not match "down" and "bandwidth" not "band hai".
 */
export function detectPriority(
  subject: string,
  message: string,
): PriorityResult {
  const haystack = normalizeForMatch(`${subject} ${message}`)
  const categories: PriorityCategory[] = []
  const matched: string[] = []
  for (const category of Object.keys(PRIORITY_KEYWORDS) as PriorityCategory[]) {
    let hit = false
    for (const keyword of PRIORITY_KEYWORDS[category]) {
      if (haystack.includes(` ${keyword} `)) {
        matched.push(keyword)
        hit = true
      }
    }
    if (hit) categories.push(category)
  }
  return {
    priority: categories.length > 0 ? 'high' : 'normal',
    categories,
    matched,
  }
}

// ------------------------------------------------------------------
// Status transitions
// ------------------------------------------------------------------

const TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  ai_attempted: ['unresolved_escalated'],
  unresolved_escalated: ['human_assigned', 'resolved'],
  // Team may hand a ticket back to the queue, or resolve it.
  human_assigned: ['resolved', 'unresolved_escalated'],
  // A client replying on a resolved ticket re-escalates it.
  resolved: ['unresolved_escalated'],
}

export function canTransition(
  from: TicketStatus,
  to: TicketStatus,
  actor: TicketActor,
): boolean {
  if (from === to) return false
  if (!TRANSITIONS[from].includes(to)) return false
  // Human takeover and resolution are team-only, and takeover is
  // only reachable from unresolved_escalated (see TRANSITIONS).
  if (to === 'human_assigned' || to === 'resolved') return actor === 'team'
  // Escalation / re-escalation: client (still not solved / replied
  // again), AI (gave up), or team handing back to the queue.
  return true
}

/** Statuses that sit in the ZenTechDev human queue in Muse. */
export function isInHumanQueue(status: TicketStatus): boolean {
  return status === 'unresolved_escalated' || status === 'human_assigned'
}

/** Status after the client adds a message (reopen / escalate). */
export function statusAfterClientMessage(status: TicketStatus): TicketStatus {
  if (status === 'resolved' || status === 'ai_attempted') {
    return 'unresolved_escalated'
  }
  return status
}

/** A team reply on an escalated ticket is the human takeover. */
export function statusAfterTeamMessage(status: TicketStatus): TicketStatus {
  if (status === 'unresolved_escalated') return 'human_assigned'
  return status
}

// ------------------------------------------------------------------
// Queue routing
// ------------------------------------------------------------------

export type QueueLane = 'urgent' | 'priority' | 'standard'

export interface QueueRouting {
  assignedTeam: typeof SUPPORT_TEAM
  lane: QueueLane
  /** Target first human response, in hours. */
  slaHours: number
}

/**
 * Every escalated ticket routes to the one ZenTechDev support queue
 * in Muse; priority and plan tier only decide the lane / SLA.
 * High priority (urgent/payment/outage) jumps first, Plan 3 next.
 */
export function routeTicket(input: {
  priority: TicketPriority
  planTier: number
}): QueueRouting {
  if (input.priority === 'high') {
    return { assignedTeam: SUPPORT_TEAM, lane: 'urgent', slaHours: 2 }
  }
  if (input.planTier >= 3) {
    return { assignedTeam: SUPPORT_TEAM, lane: 'priority', slaHours: 8 }
  }
  return { assignedTeam: SUPPORT_TEAM, lane: 'standard', slaHours: 24 }
}

// ------------------------------------------------------------------
// Input validation shared by the API route
// ------------------------------------------------------------------

export const TICKET_LIMITS = {
  subjectMax: 200,
  messageMax: 5000,
  aiAnswerMax: 10000,
} as const

export interface TicketCreateInput {
  subject: string
  message: string
  lang: string
  aiAnswer: string | null
}

export type TicketInputCheck =
  | { ok: true; value: TicketCreateInput }
  | { ok: false; error: string }

export function normalizeLang(value: unknown): string {
  if (typeof value !== 'string') return 'en'
  const lang = value.trim().toLowerCase()
  return /^[a-z]{2,3}(-[a-z]{2})?$/.test(lang) ? lang : 'en'
}

export function validateTicketCreate(body: {
  subject?: unknown
  message?: unknown
  lang?: unknown
  ai_answer?: unknown
  unresolved?: unknown
  ai_attempted?: unknown
}): TicketInputCheck {
  const subject = typeof body.subject === 'string' ? body.subject.trim() : ''
  if (!subject || subject.length > TICKET_LIMITS.subjectMax) {
    return {
      ok: false,
      error: `subject is required (max ${TICKET_LIMITS.subjectMax} characters)`,
    }
  }
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > TICKET_LIMITS.messageMax) {
    return {
      ok: false,
      error: `message is required (max ${TICKET_LIMITS.messageMax} characters)`,
    }
  }
  const escalation = checkEscalation({
    aiAnswer: body.ai_answer,
    unresolved: body.unresolved,
    aiAttempted: body.ai_attempted,
  })
  if (!escalation.ok) return escalation
  if (
    escalation.aiAnswer &&
    escalation.aiAnswer.length > TICKET_LIMITS.aiAnswerMax
  ) {
    return {
      ok: false,
      error: `ai_answer is too long (max ${TICKET_LIMITS.aiAnswerMax} characters)`,
    }
  }
  return {
    ok: true,
    value: {
      subject,
      message,
      lang: normalizeLang(body.lang),
      aiAnswer: escalation.aiAnswer,
    },
  }
}

export function validateMessageBody(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const body = value.trim()
  if (!body || body.length > TICKET_LIMITS.messageMax) return null
  return body
}
