import { describe, expect, it } from 'vitest';
import {
  MESSAGE_TEMPLATES,
  SEQUENCES,
  budgetBandFor,
  computeRoiFunnel,
  decideHotAlert,
  decideReviewReferralAsk,
  eventMonthKey,
  isOptOutMessage,
  nextFollowUp,
  renderTemplate,
  segmentReactivation,
  type AutomationLanguage,
} from './automation';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2027, 0, 1, 10, 0, 0);

describe('sequence definitions', () => {
  it('no-reply is 1h / 1d / 3d, nurture is 30/60/90d', () => {
    expect(SEQUENCES.no_reply.steps.map((s) => s.offsetMs)).toEqual([
      HOUR,
      DAY,
      3 * DAY,
    ]);
    expect(SEQUENCES.nurture.steps.map((s) => s.offsetMs)).toEqual([
      30 * DAY,
      60 * DAY,
      90 * DAY,
    ]);
    expect(SEQUENCES.quote_chase.steps.map((s) => s.offsetMs)).toEqual([
      DAY,
      3 * DAY,
      7 * DAY,
    ]);
    expect(SEQUENCES.no_show.steps[0].offsetMs).toBe(30 * 60 * 1000);
  });

  it('step ids are unique across sequences', () => {
    const ids = Object.values(SEQUENCES).flatMap((s) =>
      s.steps.map((step) => step.id)
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('message templates', () => {
  const languages: AutomationLanguage[] = [
    'hinglish',
    'english',
    'french',
    'arabic',
  ];

  it('every template exists in all four languages', () => {
    for (const [key, byLang] of Object.entries(MESSAGE_TEMPLATES)) {
      for (const lang of languages) {
        expect(byLang[lang], `${key}/${lang}`).toBeTruthy();
      }
    }
  });

  it('no template contains pricing, currency symbols or figures', () => {
    for (const byLang of Object.values(MESSAGE_TEMPLATES)) {
      for (const text of Object.values(byLang)) {
        expect(text).not.toMatch(/[₹€$£]/);
        expect(text).not.toMatch(/\d/);
        expect(text.toLowerCase()).not.toMatch(
          /\b(price|pricing|discount|offer price)\b/
        );
      }
    }
  });

  it('renders placeholders and strips missing ones cleanly', () => {
    const full = renderTemplate('no_reply_1h', 'english', {
      name: 'Asha',
      businessName: 'Flourish Events',
    });
    expect(full).toContain('Hi Asha, this is Flourish Events.');
    expect(full).not.toContain('{{');

    const bare = renderTemplate('no_reply_1d', 'hinglish', { name: 'Asha' });
    expect(bare).not.toContain('{{');
    expect(bare).not.toMatch(/\s{2,}/);
    expect(bare).not.toMatch(/\s[,.!?]/);
  });

  it('arabic and french templates render in their scripts/language', () => {
    expect(renderTemplate('nurture_30d', 'arabic', { name: 'Sara' })).toMatch(
      /[\u0600-\u06FF]/
    );
    expect(
      renderTemplate('quote_chase_1d', 'french', { name: 'Léa' })
    ).toContain('Bonjour Léa');
  });
});

describe('isOptOutMessage', () => {
  it('detects opt-outs in all four languages', () => {
    for (const text of [
      'STOP',
      'unsubscribe please',
      'band karo',
      'message mat karo',
      'Arrêt',
      'توقف',
    ]) {
      expect(isOptOutMessage(text), text).toBe(true);
    }
  });

  it('does not fire on ordinary sentences containing the words', () => {
    expect(isOptOutMessage("please don't stop, send more details")).toBe(false);
    expect(isOptOutMessage('what time does the event stop?')).toBe(false);
    expect(isOptOutMessage('')).toBe(false);
  });
});

describe('nextFollowUp', () => {
  it('waits before 1h, sends at 1h, then advances step by step', () => {
    const base = { sequence: 'no_reply' as const, anchorAt: T0 };
    expect(nextFollowUp({ ...base, now: T0 + 30 * 60 * 1000 })).toMatchObject({
      action: 'wait',
      dueAt: T0 + HOUR,
    });
    expect(nextFollowUp({ ...base, now: T0 + HOUR })).toMatchObject({
      action: 'send',
      step: { id: 'no_reply_1h' },
      overdue: false,
    });
    expect(
      nextFollowUp({
        ...base,
        now: T0 + 2 * DAY,
        sentStepIds: ['no_reply_1h'],
      })
    ).toMatchObject({ action: 'send', step: { id: 'no_reply_1d' } });
  });

  it('only ever dues the earliest unsent step (no burst)', () => {
    const decision = nextFollowUp({
      sequence: 'no_reply',
      anchorAt: T0,
      now: T0 + 10 * DAY,
    });
    expect(decision).toMatchObject({
      action: 'send',
      step: { id: 'no_reply_1h' },
      overdue: true,
    });
  });

  it('stops on reply at/after the anchor, not on an older reply', () => {
    expect(
      nextFollowUp({
        sequence: 'quote_chase',
        anchorAt: T0,
        now: T0 + 2 * DAY,
        lastInboundAt: T0 + HOUR,
      })
    ).toEqual({ action: 'stop', reason: 'replied' });
    expect(
      nextFollowUp({
        sequence: 'quote_chase',
        anchorAt: T0,
        now: T0 + 2 * DAY,
        lastInboundAt: T0 - HOUR,
      }).action
    ).toBe('send');
  });

  it('opt-out beats everything, even a due step', () => {
    expect(
      nextFollowUp({
        sequence: 'nurture',
        anchorAt: T0,
        now: T0 + 40 * DAY,
        optedOut: true,
      })
    ).toEqual({ action: 'stop', reason: 'opted_out' });
  });

  it('booked stops all sequences; lost stops short ones but not nurture', () => {
    expect(
      nextFollowUp({
        sequence: 'nurture',
        anchorAt: T0,
        now: T0 + 40 * DAY,
        status: 'booked',
      })
    ).toEqual({ action: 'stop', reason: 'status_terminal' });
    expect(
      nextFollowUp({
        sequence: 'no_reply',
        anchorAt: T0,
        now: T0 + 2 * HOUR,
        status: 'lost',
      })
    ).toEqual({ action: 'stop', reason: 'status_terminal' });
    expect(
      nextFollowUp({
        sequence: 'nurture',
        anchorAt: T0,
        now: T0 + 40 * DAY,
        status: 'lost',
      }).action
    ).toBe('send');
  });

  it('completes after the last step', () => {
    expect(
      nextFollowUp({
        sequence: 'no_show',
        anchorAt: T0,
        now: T0 + 10 * DAY,
        sentStepIds: ['no_show_30m', 'no_show_1d', 'no_show_3d'],
      })
    ).toEqual({ action: 'stop', reason: 'completed' });
  });
});

describe('decideHotAlert', () => {
  it('alerts on strong intent + qualification, with reasons', () => {
    const decision = decideHotAlert({
      now: T0,
      signals: {
        requestedCall: true,
        dateShared: true,
        budgetShared: true,
        eventInDays: 20,
      },
    });
    expect(decision.alert).toBe(true);
    expect(decision.level).toBe('hot');
    expect(decision.score).toBeGreaterThanOrEqual(60);
    expect(decision.reasons).toContain('requested a call');
  });

  it('does not alert below threshold', () => {
    const decision = decideHotAlert({
      now: T0,
      signals: { dateShared: true, cityShared: true },
    });
    expect(decision).toMatchObject({
      alert: false,
      level: 'cold',
      suppressedReason: 'below_threshold',
    });
  });

  it('cooldown suppresses duplicate alerts, then expires', () => {
    const signals = {
      requestedCall: true,
      askedForQuotation: true,
      dateShared: true,
    };
    expect(
      decideHotAlert({ now: T0, signals, lastAlertedAt: T0 - HOUR })
    ).toMatchObject({ alert: false, suppressedReason: 'cooldown' });
    expect(
      decideHotAlert({ now: T0, signals, lastAlertedAt: T0 - 7 * HOUR }).alert
    ).toBe(true);
  });

  it('opt-out suppresses even a hot lead; score caps at 100', () => {
    const signals = {
      requestedCall: true,
      askedForQuotation: true,
      askedAvailability: true,
      viewedQuotation: true,
      dateShared: true,
      budgetShared: true,
      cityShared: true,
      guestsShared: true,
      eventInDays: 5,
      replyWithinMinutes: 2,
    };
    expect(decideHotAlert({ now: T0, signals, optedOut: true })).toMatchObject({
      alert: false,
      score: 100,
      suppressedReason: 'opted_out',
    });
  });
});

describe('decideReviewReferralAsk', () => {
  it('unknown satisfaction: wait a day, then ask', () => {
    expect(
      decideReviewReferralAsk({ eventCompletedAt: T0, now: T0 + HOUR })
    ).toMatchObject({ action: 'wait', dueAt: T0 + DAY });
    expect(
      decideReviewReferralAsk({ eventCompletedAt: T0, now: T0 + DAY })
    ).toMatchObject({
      action: 'ask_satisfaction',
      templateKey: 'satisfaction_check',
      route: 'private',
    });
  });

  it('happy: review at day 1, referral a week out, each once', () => {
    const base = { eventCompletedAt: T0, satisfaction: 'happy' as const };
    expect(decideReviewReferralAsk({ ...base, now: T0 + DAY })).toMatchObject({
      action: 'ask_review',
      route: 'public',
      templateKey: 'review_ask',
    });
    expect(
      decideReviewReferralAsk({
        ...base,
        now: T0 + 3 * DAY,
        reviewAskedAt: T0 + DAY,
      })
    ).toMatchObject({ action: 'wait', dueAt: T0 + 7 * DAY });
    expect(
      decideReviewReferralAsk({
        ...base,
        now: T0 + 7 * DAY,
        reviewAskedAt: T0 + DAY,
      })
    ).toMatchObject({ action: 'ask_referral', templateKey: 'referral_ask' });
    expect(
      decideReviewReferralAsk({
        ...base,
        now: T0 + 30 * DAY,
        reviewAskedAt: T0 + DAY,
        referralAskedAt: T0 + 7 * DAY,
      }).action
    ).toBe('none');
  });

  it('unhappy/neutral route to private feedback, never public review', () => {
    expect(
      decideReviewReferralAsk({
        eventCompletedAt: T0,
        now: T0 + DAY,
        satisfaction: 'unhappy',
      })
    ).toMatchObject({
      action: 'private_feedback',
      route: 'private',
      alertOwner: true,
    });
    expect(
      decideReviewReferralAsk({
        eventCompletedAt: T0,
        now: T0 + DAY,
        satisfaction: 'neutral',
      })
    ).toMatchObject({ action: 'private_feedback', alertOwner: false });
  });

  it('opted out or event not finished: nothing', () => {
    expect(
      decideReviewReferralAsk({
        eventCompletedAt: T0,
        now: T0 + DAY,
        satisfaction: 'happy',
        optedOut: true,
      }).action
    ).toBe('none');
    expect(
      decideReviewReferralAsk({ eventCompletedAt: T0, now: T0 - HOUR }).action
    ).toBe('none');
  });
});

describe('reactivation segmentation', () => {
  const contacts = [
    {
      id: 'a',
      optedIn: true,
      status: 'lost' as const,
      eventDate: Date.UTC(2027, 1, 14),
      budget: 200_000,
    },
    {
      id: 'b',
      optedIn: true,
      status: 'nurture' as const,
      eventDate: Date.UTC(2027, 1, 2),
      budget: 40_000,
    },
    { id: 'c', optedIn: false, status: 'lost' as const },
    { id: 'd', optedIn: true, optedOut: true, status: 'lost' as const },
    { id: 'e', optedIn: true, status: 'booked' as const },
    {
      id: 'f',
      optedIn: true,
      status: 'lost' as const,
      outreachAt: [T0 - 20 * DAY, T0 - 16 * DAY],
    },
    {
      id: 'g',
      optedIn: true,
      status: 'lost' as const,
      outreachAt: [T0 - 3 * DAY],
    },
  ];

  it('opt-in only, booked excluded, frequency cap + min gap applied', () => {
    const result = segmentReactivation(contacts, { now: T0 });
    expect(result.eligible.map((e) => e.id)).toEqual(['b', 'a']);
    const reasons = Object.fromEntries(
      result.excluded.map((e) => [e.id, e.reason])
    );
    expect(reasons).toEqual({
      c: 'not_opted_in',
      d: 'opted_out',
      e: 'already_booked',
      f: 'frequency_cap',
      g: 'min_gap',
    });
  });

  it('segments by event month | budget band | status', () => {
    const result = segmentReactivation(contacts, { now: T0 });
    expect(result.segments).toEqual({
      '2027-02|low|nurture': ['b'],
      '2027-02|high|lost': ['a'],
    });
  });

  it('filters by event month, budget band and status', () => {
    expect(
      segmentReactivation(contacts, { now: T0, eventMonth: '2027-03' }).eligible
    ).toEqual([]);
    expect(
      segmentReactivation(contacts, {
        now: T0,
        budgetBands: ['high'],
      }).eligible.map((e) => e.id)
    ).toEqual(['a']);
    expect(
      segmentReactivation(contacts, {
        now: T0,
        statuses: ['nurture'],
      }).eligible.map((e) => e.id)
    ).toEqual(['b']);
  });

  it('budget bands and month keys handle missing values', () => {
    expect(budgetBandFor(null)).toBe('unknown');
    expect(budgetBandFor(0)).toBe('unknown');
    expect(budgetBandFor(10_000)).toBe('low');
    expect(budgetBandFor(50_000)).toBe('mid');
    expect(budgetBandFor(150_000)).toBe('high');
    expect(budgetBandFor(300_000)).toBe('premium');
    expect(eventMonthKey(null)).toBe('unknown');
    expect(eventMonthKey(Date.UTC(2027, 11, 31))).toBe('2027-12');
  });
});

describe('computeRoiFunnel', () => {
  const leads = [
    // meta_ads: 4 leads → 3 qualified → 2 quotes → 1 booked
    {
      source: 'meta_ads',
      createdAt: T0,
      firstResponseAt: T0 + 3 * 60 * 1000,
      qualifiedAt: T0 + HOUR,
      quoteSentAt: T0 + DAY,
      bookedAt: T0 + 2 * DAY,
    },
    {
      source: 'meta_ads',
      createdAt: T0,
      firstResponseAt: T0 + 30 * 60 * 1000,
      qualifiedAt: T0 + HOUR,
      quoteSentAt: T0 + DAY,
    },
    {
      source: 'meta_ads',
      createdAt: T0,
      firstResponseAt: T0 + 90 * 60 * 1000,
      qualifiedAt: T0 + HOUR,
    },
    { source: 'meta_ads', createdAt: T0 },
    // referral: 1 lead, booked, no spend tracked
    { source: 'referral', createdAt: T0, stage: 'booked' as const },
  ];

  it('computes stage counts, conversions and CPL/CPQL/CPB', () => {
    const { total, bySource } = computeRoiFunnel(leads, { meta_ads: 4000 });
    const meta = bySource.find((s) => s.source === 'meta_ads')!;
    expect(meta).toMatchObject({
      leads: 4,
      qualified: 3,
      quotes: 2,
      booked: 1,
      cpl: 1000,
      cpql: 4000 / 3,
      cpb: 4000,
    });
    expect(meta.leadToQualified).toBeCloseTo(0.75);
    expect(meta.qualifiedToQuote).toBeCloseTo(2 / 3);
    expect(meta.quoteToBooked).toBeCloseTo(0.5);
    expect(meta.leadToBooked).toBeCloseTo(0.25);
    expect(total).toMatchObject({ leads: 5, booked: 2, spend: 4000 });
  });

  it('response-time stats: median, mean, within 5/60 min', () => {
    const { bySource } = computeRoiFunnel(leads, { meta_ads: 4000 });
    const meta = bySource.find((s) => s.source === 'meta_ads')!;
    expect(meta.responseTime.responded).toBe(3);
    expect(meta.responseTime.medianMinutes).toBe(30);
    expect(meta.responseTime.meanMinutes).toBeCloseTo((3 + 30 + 90) / 3);
    expect(meta.responseTime.within5Min).toBeCloseTo(1 / 4);
    expect(meta.responseTime.within60Min).toBeCloseTo(2 / 4);
  });

  it('unknown spend → null costs; spend-only source still appears', () => {
    const { bySource } = computeRoiFunnel(leads, { dead_source: 500 });
    const referral = bySource.find((s) => s.source === 'referral')!;
    expect(referral.spend).toBeNull();
    expect(referral.cpl).toBeNull();
    const dead = bySource.find((s) => s.source === 'dead_source')!;
    expect(dead).toMatchObject({ leads: 0, spend: 500, cpl: null });
    expect(dead.leadToQualified).toBeNull();
    expect(dead.responseTime.medianMinutes).toBeNull();
  });

  it('empty input yields nulls, never NaN/Infinity', () => {
    const { total, bySource } = computeRoiFunnel([]);
    expect(bySource).toEqual([]);
    expect(total.leads).toBe(0);
    expect(total.cpl).toBeNull();
    expect(total.leadToBooked).toBeNull();
  });
});
