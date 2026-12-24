import { describe, expect, it } from 'vitest'

import {
  SUPPORT_TEAM,
  canTransition,
  checkEscalation,
  detectPriority,
  isInHumanQueue,
  isTicketStatus,
  normalizeLang,
  routeTicket,
  statusAfterClientMessage,
  statusAfterTeamMessage,
  validateMessageBody,
  validateTicketCreate,
} from './tickets'

describe('checkEscalation — tickets only after AI tried and failed', () => {
  it('accepts ai_answer + unresolved=true', () => {
    expect(
      checkEscalation({ aiAnswer: 'Try reconnecting…', unresolved: true }),
    ).toEqual({ ok: true, aiAnswer: 'Try reconnecting…' })
  })

  it('rejects without the unresolved flag', () => {
    const res = checkEscalation({ aiAnswer: 'Try reconnecting…' })
    expect(res.ok).toBe(false)
  })

  it('rejects unresolved=false (AI solved it — no ticket)', () => {
    const res = checkEscalation({
      aiAnswer: 'Try reconnecting…',
      unresolved: false,
    })
    expect(res.ok).toBe(false)
  })

  it('rejects without proof the AI tried', () => {
    expect(checkEscalation({ unresolved: true }).ok).toBe(false)
    expect(checkEscalation({ aiAnswer: '   ', unresolved: true }).ok).toBe(
      false,
    )
  })

  it('accepts ai_attempted=true when the AI produced no answer', () => {
    expect(
      checkEscalation({ unresolved: true, aiAttempted: true }),
    ).toEqual({ ok: true, aiAnswer: null })
  })
})

describe('detectPriority', () => {
  it('flags English urgent/payment/outage as high', () => {
    expect(detectPriority('Urgent', 'please help asap').priority).toBe('high')
    expect(detectPriority('Payment issue', 'I was charged twice').categories)
      .toContain('payment')
    expect(detectPriority('WhatsApp down', 'messages not sending').categories)
      .toContain('outage')
  })

  it('flags Hinglish as clients type it', () => {
    expect(
      detectPriority('Jaldi help chahiye', 'whatsapp band ho gaya hai')
        .priority,
    ).toBe('high')
    expect(
      detectPriority('Paisa kat gaya', 'payment nahi hua lekin paise kat gaye')
        .categories,
    ).toContain('payment')
    expect(
      detectPriority('Login problem', 'login nahi ho raha, turant dekho')
        .priority,
    ).toBe('high')
    expect(
      detectPriority('Reply issue', 'customer ko reply nahi aa raha')
        .categories,
    ).toContain('outage')
  })

  it('keeps routine questions normal', () => {
    const res = detectPriority(
      'Template banana hai',
      'new message template kaise banau?',
    )
    expect(res.priority).toBe('normal')
    expect(res.matched).toEqual([])
  })

  it('does not substring-match inside other words', () => {
    // "download" must not match "down", "bandwidth" not "band hai".
    expect(
      detectPriority('Report download', 'bandwidth kitni chahiye?').priority,
    ).toBe('normal')
  })
})

describe('status transitions', () => {
  it('follows ai_attempted -> unresolved_escalated -> human_assigned -> resolved', () => {
    expect(canTransition('ai_attempted', 'unresolved_escalated', 'client')).toBe(true)
    expect(canTransition('unresolved_escalated', 'human_assigned', 'team')).toBe(true)
    expect(canTransition('human_assigned', 'resolved', 'team')).toBe(true)
  })

  it('human takeover only after escalation, only by team', () => {
    expect(canTransition('ai_attempted', 'human_assigned', 'team')).toBe(false)
    expect(canTransition('unresolved_escalated', 'human_assigned', 'client')).toBe(false)
    expect(canTransition('unresolved_escalated', 'human_assigned', 'ai')).toBe(false)
  })

  it('clients/AI cannot resolve; team can resolve from queue or assigned', () => {
    expect(canTransition('human_assigned', 'resolved', 'client')).toBe(false)
    expect(canTransition('unresolved_escalated', 'resolved', 'team')).toBe(true)
    expect(canTransition('ai_attempted', 'resolved', 'team')).toBe(false)
  })

  it('team can hand back; client reply re-escalates a resolved ticket', () => {
    expect(canTransition('human_assigned', 'unresolved_escalated', 'team')).toBe(true)
    expect(canTransition('resolved', 'unresolved_escalated', 'client')).toBe(true)
    expect(canTransition('resolved', 'human_assigned', 'team')).toBe(false)
  })

  it('rejects no-op transitions', () => {
    expect(canTransition('resolved', 'resolved', 'team')).toBe(false)
  })

  it('human queue holds only escalated/assigned tickets', () => {
    expect(isInHumanQueue('ai_attempted')).toBe(false)
    expect(isInHumanQueue('unresolved_escalated')).toBe(true)
    expect(isInHumanQueue('human_assigned')).toBe(true)
    expect(isInHumanQueue('resolved')).toBe(false)
  })

  it('message-driven status changes', () => {
    expect(statusAfterClientMessage('resolved')).toBe('unresolved_escalated')
    expect(statusAfterClientMessage('ai_attempted')).toBe('unresolved_escalated')
    expect(statusAfterClientMessage('human_assigned')).toBe('human_assigned')
    // Team reply on an escalated ticket is the takeover.
    expect(statusAfterTeamMessage('unresolved_escalated')).toBe('human_assigned')
    expect(statusAfterTeamMessage('human_assigned')).toBe('human_assigned')
    expect(statusAfterTeamMessage('resolved')).toBe('resolved')
  })

  it('isTicketStatus validates the enum', () => {
    expect(isTicketStatus('unresolved_escalated')).toBe(true)
    expect(isTicketStatus('open')).toBe(false)
    expect(isTicketStatus(undefined)).toBe(false)
  })
})

describe('routeTicket — one ZenTechDev queue in Muse', () => {
  it('always assigns to the support team', () => {
    for (const priority of ['normal', 'high'] as const) {
      for (const planTier of [1, 2, 3]) {
        expect(routeTicket({ priority, planTier }).assignedTeam).toBe(
          SUPPORT_TEAM,
        )
      }
    }
    expect(SUPPORT_TEAM).toBe('zentechdev-support-muse')
  })

  it('high priority jumps to urgent lane regardless of plan', () => {
    expect(routeTicket({ priority: 'high', planTier: 1 })).toMatchObject({
      lane: 'urgent',
      slaHours: 2,
    })
  })

  it('Plan 3 normal tickets get the priority lane', () => {
    expect(routeTicket({ priority: 'normal', planTier: 3 })).toMatchObject({
      lane: 'priority',
      slaHours: 8,
    })
    expect(routeTicket({ priority: 'normal', planTier: 2 })).toMatchObject({
      lane: 'standard',
      slaHours: 24,
    })
  })
})

describe('validateTicketCreate', () => {
  const base = {
    subject: 'WhatsApp band ho gaya',
    message: 'Subah se message nahi ja raha',
    ai_answer: 'Reconnect your WhatsApp number from Settings.',
    unresolved: true,
  }

  it('accepts a valid escalation and normalizes lang', () => {
    const res = validateTicketCreate({ ...base, lang: 'HI' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.value.lang).toBe('hi')
      expect(res.value.aiAnswer).toContain('Reconnect')
    }
  })

  it('defaults lang to en and rejects junk lang values', () => {
    expect(normalizeLang(undefined)).toBe('en')
    expect(normalizeLang('en-IN')).toBe('en-in')
    expect(normalizeLang('english please')).toBe('en')
  })

  it('rejects missing subject/message and oversized fields', () => {
    expect(validateTicketCreate({ ...base, subject: ' ' }).ok).toBe(false)
    expect(validateTicketCreate({ ...base, message: '' }).ok).toBe(false)
    expect(
      validateTicketCreate({ ...base, subject: 'x'.repeat(201) }).ok,
    ).toBe(false)
    expect(
      validateTicketCreate({ ...base, message: 'x'.repeat(5001) }).ok,
    ).toBe(false)
  })

  it('rejects escalation without AI attempt / unresolved flag', () => {
    expect(validateTicketCreate({ ...base, unresolved: undefined }).ok).toBe(false)
    expect(validateTicketCreate({ ...base, ai_answer: undefined }).ok).toBe(false)
  })
})

describe('validateMessageBody', () => {
  it('trims and bounds-checks', () => {
    expect(validateMessageBody('  hello  ')).toBe('hello')
    expect(validateMessageBody('')).toBeNull()
    expect(validateMessageBody(42)).toBeNull()
    expect(validateMessageBody('x'.repeat(5001))).toBeNull()
  })
})
