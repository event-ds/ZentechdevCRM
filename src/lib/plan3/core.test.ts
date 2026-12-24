import { describe, expect, it } from 'vitest';
import {
  dateConflict,
  findDateConflicts,
  followupPlan,
  languagePrompt,
  leadScore,
  paymentSchedule,
  quoteTotals,
  reactivationCheck,
  reactivationEligible,
  reviewRoute,
  roiFunnel,
} from './core';

describe('quoteTotals', () => {
  it('sums qty × unitPrice lines with discount then tax', () => {
    const t = quoteTotals(
      [
        { label: 'Decor', qty: 1, unitPrice: 100000 },
        { label: 'Chairs', qty: 200, unitPrice: 50 },
      ],
      10,
      18
    );
    expect(t.lineTotals).toEqual([100000, 10000]);
    expect(t.subtotal).toBe(110000);
    expect(t.discountAmount).toBe(11000);
    expect(t.discount).toBe(11000);
    expect(t.taxable).toBe(99000);
    expect(t.taxAmount).toBe(17820);
    expect(t.tax).toBe(17820);
    expect(t.total).toBe(116820);
  });

  it('accepts amount / quantity / price aliases and defaults qty to 1', () => {
    const t = quoteTotals([
      { amount: 5000 },
      { quantity: 2, price: 1000 },
      { unitPrice: 250 },
    ]);
    expect(t.lineTotals).toEqual([5000, 2000, 250]);
    expect(t.total).toBe(7250);
  });

  it('handles empty/null items and clamps discount/tax', () => {
    expect(quoteTotals([]).total).toBe(0);
    expect(quoteTotals(null).subtotal).toBe(0);
    expect(quoteTotals(undefined, 10, 18).total).toBe(0);
    // Discount over 100% cannot make the total negative.
    expect(quoteTotals([{ amount: 1000 }], 150, 18).total).toBe(0);
    // Negative tax is ignored.
    expect(quoteTotals([{ amount: 1000 }], 0, -5).total).toBe(1000);
  });

  it('rounds money to 2dp so columns add up', () => {
    const t = quoteTotals([{ qty: 3, unitPrice: 33.333 }], 10, 18);
    expect(t.subtotal).toBe(100);
    expect(t.discountAmount).toBe(10);
    expect(t.taxAmount).toBe(16.2);
    expect(t.total).toBe(106.2);
  });
});

describe('paymentSchedule', () => {
  it('splits 30/40/30 with dates for a far-out event', () => {
    const s = paymentSchedule(100000, '2027-03-01', {
      fromDate: '2026-12-24',
    });
    expect(s.map((p) => p.kind)).toEqual(['advance', 'mid', 'final']);
    expect(s.map((p) => p.amount)).toEqual([30000, 40000, 30000]);
    expect(s[0].dueDate).toBe('2026-12-24');
    expect(s[1].dueDate).toBe('2027-01-30'); // event − 30d
    expect(s[2].dueDate).toBe('2027-02-22'); // event − 7d
  });

  it('installments always sum to the total, even with odd amounts', () => {
    const s = paymentSchedule(99999.99, '2027-03-01', {
      fromDate: '2026-12-24',
    });
    const sum = s.reduce((acc, p) => acc + p.amount, 0);
    expect(Math.round(sum * 100) / 100).toBe(99999.99);
  });

  it('compresses dates for a near event and never passes the event', () => {
    const s = paymentSchedule(50000, '2027-01-03', {
      fromDate: '2026-12-24',
    }); // 10 days out
    expect(s[0].dueDate).toBe('2026-12-24');
    expect(s[1].dueDate).toBe('2026-12-29'); // halfway (ceil)
    expect(s[2].dueDate).toBe('2027-01-03'); // event day
  });

  it('mid-range events: mid halfway, final 3 days before', () => {
    const s = paymentSchedule(50000, '2027-01-23', {
      fromDate: '2026-12-24',
    }); // 30 days out
    expect(s[1].dueDate).toBe('2027-01-08');
    expect(s[2].dueDate).toBe('2027-01-20');
  });

  it('past or missing event date: everything due on fromDate', () => {
    for (const event of ['2026-12-01', null, undefined, 'not-a-date']) {
      const s = paymentSchedule(10000, event, { fromDate: '2026-12-24' });
      expect(s.every((p) => p.dueDate === '2026-12-24')).toBe(true);
    }
  });

  it('supports custom percentages', () => {
    const s = paymentSchedule(100000, '2027-03-01', {
      fromDate: '2026-12-24',
      advancePct: 50,
      midPct: 25,
    });
    expect(s.map((p) => p.amount)).toEqual([50000, 25000, 25000]);
    expect(s[2].pct).toBe(25);
  });
});

describe('dateConflict', () => {
  const now = '2026-12-24T10:00:00Z';
  it('booked and blocked dates always conflict', () => {
    expect(
      dateConflict(
        [{ event_date: '2027-02-14', status: 'booked' }],
        '2027-02-14',
        { now }
      )
    ).toBe(true);
    expect(
      dateConflict(
        [{ event_date: '2027-02-14', status: 'blocked' }],
        '2027-02-14',
        { now }
      )
    ).toBe(true);
  });

  it('active holds conflict, expired holds do not', () => {
    expect(
      dateConflict(
        [
          {
            event_date: '2027-02-14',
            status: 'hold',
            expires_at: '2026-12-31T00:00:00Z',
          },
        ],
        '2027-02-14',
        { now }
      )
    ).toBe(true);
    expect(
      dateConflict(
        [
          {
            event_date: '2027-02-14',
            status: 'hold',
            expires_at: '2026-12-20T00:00:00Z',
          },
        ],
        '2027-02-14',
        { now }
      )
    ).toBe(false);
    // No expiry = still held.
    expect(
      dateConflict(
        [{ event_date: '2027-02-14', status: 'hold' }],
        '2027-02-14',
        { now }
      )
    ).toBe(true);
  });

  it('other dates / empty lists do not conflict; camelCase accepted', () => {
    expect(dateConflict([], '2027-02-14', { now })).toBe(false);
    expect(dateConflict(null, '2027-02-14', { now })).toBe(false);
    expect(
      dateConflict(
        [{ eventDate: '2027-02-15', status: 'booked' }],
        '2027-02-14',
        { now }
      )
    ).toBe(false);
    expect(
      findDateConflicts(
        [{ eventDate: '2027-02-14', status: 'booked' }],
        '2027-02-14',
        { now }
      )
    ).toHaveLength(1);
  });
});

describe('leadScore', () => {
  it('scores a strong lead hot with reasons', () => {
    const s = leadScore({
      budget: 300000,
      minBudget: 100000,
      hasDate: '2027-02-14',
      city: 'Indore',
      guests: 600,
      repliedFast: true,
    });
    expect(s.score).toBe(100);
    expect(s.band).toBe('hot');
    expect(s.reasons.length).toBeGreaterThanOrEqual(5);
    expect(s.summary).toContain('Hot lead (100/100)');
  });

  it('scores an unknown lead cold', () => {
    const s = leadScore({});
    expect(s.score).toBe(0);
    expect(s.band).toBe('cold');
    expect(s.reasons).toContain('Budget not shared yet');
  });

  it('budget bands relative to minBudget', () => {
    expect(leadScore({ budget: 100000, minBudget: 100000 }).score).toBe(30);
    expect(leadScore({ budget: 80000, minBudget: 100000 }).score).toBe(18);
    expect(leadScore({ budget: 40000, minBudget: 100000 }).score).toBe(8);
    expect(leadScore({ budget: 50000 }).score).toBe(20); // no minimum set
  });

  it('warm band and repliedFast as minutes', () => {
    const s = leadScore({
      budget: 100000,
      minBudget: 100000,
      hasDate: true,
      repliedFast: 30,
    });
    expect(s.score).toBe(70);
    expect(s.band).toBe('hot');
    const warm = leadScore({ hasDate: true, city: 'Bhopal', guests: 100 });
    expect(warm.score).toBe(38);
    expect(warm.band).toBe('cold');
    const warm2 = leadScore({ budget: 50000, hasDate: true, city: 'Bhopal' });
    expect(warm2.score).toBe(50);
    expect(warm2.band).toBe('warm');
    // Slow reply earns nothing.
    expect(leadScore({ repliedFast: 600 }).score).toBe(0);
  });
});

describe('followupPlan', () => {
  it('quote_sent: +1/+3/+7 days at 10:00 IST, stop on reply', () => {
    const plan = followupPlan('quote_sent', '2026-12-24');
    expect(plan.map((p) => p.offsetDays)).toEqual([1, 3, 7]);
    expect(plan[0].dueAt).toBe('2026-12-25T04:30:00.000Z');
    expect(plan[2].dueAt).toBe('2026-12-31T04:30:00.000Z');
    expect(plan.every((p) => p.stopOnReply)).toBe(true);
    expect(plan.every((p) => p.kind === 'quote_sent')).toBe(true);
    expect(plan.every((p) => p.message.length > 0)).toBe(true);
  });

  it('payment_due anchors on the due date (-3/0/+2)', () => {
    const plan = followupPlan('payment_due', '2027-01-10');
    expect(plan.map((p) => p.dueAt.slice(0, 10))).toEqual([
      '2027-01-07',
      '2027-01-10',
      '2027-01-12',
    ]);
  });

  it('event_reminder and review_request anchor on the event date', () => {
    expect(
      followupPlan('event_reminder', '2027-02-14').map((p) =>
        p.dueAt.slice(0, 10)
      )
    ).toEqual(['2027-02-07', '2027-02-13']);
    expect(
      followupPlan('review_request', '2027-02-14').map((p) =>
        p.dueAt.slice(0, 10)
      )
    ).toEqual(['2027-02-15', '2027-02-18']);
  });

  it('unknown kinds fall back to generic steps but keep the label', () => {
    const plan = followupPlan('something_new', '2026-12-24');
    expect(plan.map((p) => p.offsetDays)).toEqual([2, 5]);
    expect(plan[0].kind).toBe('something_new');
  });
});

describe('reviewRoute', () => {
  it('4-5 stars go to Google with a referral ask', () => {
    for (const rating of [4, 5]) {
      const r = reviewRoute(rating);
      expect(r.route).toBe('google');
      expect(r.status).toBe('received');
      expect(r.sendGoogleReview).toBe(true);
      expect(r.askReferral).toBe(true);
    }
  });

  it('1-3 stars go to private feedback first', () => {
    for (const rating of [1, 2, 3]) {
      const r = reviewRoute(rating);
      expect(r.route).toBe('private_feedback');
      expect(r.status).toBe('private_feedback');
      expect(r.sendGoogleReview).toBe(false);
      expect(r.askReferral).toBe(false);
    }
  });
});

describe('reactivationEligible', () => {
  const now = '2026-12-24T10:00:00Z';
  it('opted-in and quiet for 30+ days is eligible', () => {
    expect(
      reactivationEligible(
        { optIn: true, lastContactAt: '2026-11-01T10:00:00Z' },
        { now }
      )
    ).toBe(true);
    // Snake_case DB shape works too.
    expect(
      reactivationEligible(
        { opt_in: true, last_contact_at: '2026-11-01T10:00:00Z' },
        { now }
      )
    ).toBe(true);
  });

  it('opt-out always wins, even with opt-in', () => {
    expect(
      reactivationEligible(
        { optIn: true, optOut: true, lastContactAt: '2026-01-01T00:00:00Z' },
        { now }
      )
    ).toBe(false);
  });

  it('no opt-in is ineligible by default, eligible if optInOnly off', () => {
    const contact = { lastContactAt: '2026-01-01T00:00:00Z' };
    expect(reactivationEligible(contact, { now })).toBe(false);
    expect(reactivationEligible(contact, { now, optInOnly: false })).toBe(true);
  });

  it('recently contacted leads are not reactivated', () => {
    const check = reactivationCheck(
      { optIn: true, lastContactAt: '2026-12-20T10:00:00Z' },
      { now }
    );
    expect(check.eligible).toBe(false);
    expect(check.reason).toContain('< 30');
  });
});

describe('roiFunnel', () => {
  it('computes stage rates and unit costs', () => {
    const f = roiFunnel({
      leads: 100,
      replied: 60,
      quotesSent: 40,
      bookings: 10,
      revenue: 1000000,
      adSpend: 50000,
    });
    expect(f.replyRate).toBe(0.6);
    expect(f.quoteRate).toBe(0.4);
    expect(f.acceptRate).toBe(0.25);
    expect(f.leadToBookingRate).toBe(0.1);
    expect(f.costPerLead).toBe(500);
    expect(f.costPerBooking).toBe(5000);
    expect(f.roas).toBe(20);
    expect(f.revenuePerLead).toBe(10000);
  });

  it('zero denominators give 0, never NaN/Infinity', () => {
    const f = roiFunnel({});
    expect(f.replyRate).toBe(0);
    expect(f.acceptRate).toBe(0);
    expect(f.costPerLead).toBe(0);
    expect(f.roas).toBe(0);
  });

  it('accepts alias keys', () => {
    const f = roiFunnel({
      leads: 10,
      conversations: 5,
      quotations: 4,
      quotesAccepted: 2,
      spend: 1000,
      revenue: 5000,
    });
    expect(f.replied).toBe(5);
    expect(f.quotesSent).toBe(4);
    expect(f.bookings).toBe(2);
    expect(f.adSpend).toBe(1000);
  });
});

describe('languagePrompt', () => {
  it('resolves codes, names, variants and hinglish', () => {
    expect(languagePrompt('hi')).toContain('Hindi');
    expect(languagePrompt('Hindi')).toContain('Devanagari');
    expect(languagePrompt('hi-IN')).toContain('Hindi');
    expect(languagePrompt('hinglish')).toContain('Hinglish');
    expect(languagePrompt('mr')).toContain('Marathi');
    expect(languagePrompt('fr')).toContain('French');
  });

  it('defaults to English and names unknown languages', () => {
    expect(languagePrompt()).toContain('English');
    expect(languagePrompt('')).toContain('English');
    expect(languagePrompt(null)).toContain('English');
    expect(languagePrompt('Klingon')).toContain('Klingon');
  });
});
