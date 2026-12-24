import { describe, expect, it } from 'vitest';
import {
  adSpendInRange,
  buildRoiReport,
  contactStageRank,
  inRange,
  normalizeSource,
  resolveDateRange,
  stageRankFromText,
  type RoiAdSpend,
  type RoiContact,
  type RoiPayment,
  type RoiQuotation,
} from './roi';

const NOW = new Date('2026-12-24T10:00:00Z');
const RANGE30 = resolveDateRange('30d', NOW); // 2026-11-25 .. 2026-12-24

describe('normalizeSource', () => {
  it('passes through canonical values', () => {
    expect(normalizeSource('whatsapp')).toBe('whatsapp');
    expect(normalizeSource('meta_ads')).toBe('meta_ads');
    expect(normalizeSource(' Meta Ads ')).toBe('meta_ads');
    expect(normalizeSource('INSTAGRAM')).toBe('instagram');
  });

  it('maps aliases and free text', () => {
    expect(normalizeSource('IG DM')).toBe('instagram');
    expect(normalizeSource('insta')).toBe('instagram');
    expect(normalizeSource('Facebook')).toBe('meta_ads');
    expect(normalizeSource('ctwa')).toBe('meta_ads');
    expect(normalizeSource('WA')).toBe('whatsapp');
    expect(normalizeSource('Google search')).toBe('website');
    expect(normalizeSource('landing page')).toBe('website');
    expect(normalizeSource('referral')).toBe('other');
    expect(normalizeSource('walk-in')).toBe('other');
  });

  it('treats a CTWA referral payload as meta_ads', () => {
    expect(normalizeSource(null, { source_type: 'ad', headline: 'Sale' })).toBe(
      'meta_ads'
    );
    expect(normalizeSource({ source_type: 'post' })).toBe('meta_ads');
    // An explicit column wins over the referral payload.
    expect(normalizeSource('instagram', { source_type: 'ad' })).toBe(
      'instagram'
    );
  });

  it('buckets empty / unknown under other', () => {
    expect(normalizeSource(null)).toBe('other');
    expect(normalizeSource('')).toBe('other');
    expect(normalizeSource(undefined)).toBe('other');
    expect(normalizeSource('carrier pigeon')).toBe('other');
  });
});

describe('resolveDateRange', () => {
  it('7/30/90 day presets end today, inclusive', () => {
    expect(resolveDateRange('7d', NOW)).toMatchObject({
      startKey: '2026-12-18',
      endKey: '2026-12-24',
      days: 7,
      fallback: false,
    });
    expect(RANGE30).toMatchObject({
      startKey: '2026-11-25',
      endKey: '2026-12-24',
      days: 30,
    });
    expect(resolveDateRange('90d', NOW)).toMatchObject({
      startKey: '2026-09-26',
      days: 90,
    });
  });

  it('custom range accepts either order', () => {
    const r = resolveDateRange('custom', NOW, {
      start: '2026-12-10',
      end: '2026-12-01',
    });
    expect(r).toMatchObject({
      startKey: '2026-12-01',
      endKey: '2026-12-10',
      days: 10,
      fallback: false,
    });
  });

  it('invalid custom range falls back to 30d and says so', () => {
    const r = resolveDateRange('custom', NOW, { start: 'nope', end: '' });
    expect(r.preset).toBe('custom');
    expect(r.fallback).toBe(true);
    expect(r.days).toBe(30);
    expect(
      resolveDateRange('custom', NOW, {
        start: '2026-02-31',
        end: '2026-03-01',
      }).fallback
    ).toBe(true);
  });

  it('inRange compares by calendar day', () => {
    expect(inRange('2026-11-25T23:59:00Z', RANGE30)).toBe(true);
    expect(inRange('2026-12-24', RANGE30)).toBe(true);
    expect(inRange('2026-11-24', RANGE30)).toBe(false);
    expect(inRange('2026-12-25', RANGE30)).toBe(false);
    expect(inRange(null, RANGE30)).toBe(false);
  });
});

describe('stageRankFromText / contactStageRank', () => {
  it('maps pipeline stage names, disqualified never qualifies', () => {
    expect(stageRankFromText('New Lead')).toBe(0);
    expect(stageRankFromText('Qualified')).toBe(1);
    expect(stageRankFromText('Disqualified')).toBe(0);
    expect(stageRankFromText('Call Booked')).toBe(2);
    expect(stageRankFromText('Quotation Sent')).toBe(3);
    expect(stageRankFromText('Booked')).toBe(4);
    expect(stageRankFromText('Closed Won')).toBe(5);
    expect(stageRankFromText(null)).toBe(0);
  });

  it('uses score/band, flags, quotations and payments', () => {
    expect(contactStageRank({ id: 'a' })).toBe(0);
    expect(contactStageRank({ id: 'a', score: 39 })).toBe(0);
    expect(contactStageRank({ id: 'a', score: 40 })).toBe(1);
    expect(contactStageRank({ id: 'a', band: 'hot' })).toBe(1);
    expect(contactStageRank({ id: 'a', call_booked: true })).toBe(2);
    expect(contactStageRank({ id: 'a' }, [{ id: 'q', status: 'draft' }])).toBe(
      0
    );
    expect(contactStageRank({ id: 'a' }, [{ id: 'q', status: 'sent' }])).toBe(
      3
    );
    expect(
      contactStageRank({ id: 'a' }, [{ id: 'q', status: 'accepted' }])
    ).toBe(4);
    expect(contactStageRank({ id: 'a' }, [], true)).toBe(5);
  });
});

describe('adSpendInRange', () => {
  it('prorates spend by overlapping days', () => {
    const rows: RoiAdSpend[] = [
      // 30-day period, fully inside the 30d range.
      {
        source: 'meta_ads',
        amount: 30000,
        period_start: '2026-11-25',
        period_end: '2026-12-24',
      },
      // 10-day period, only 5 days (20–24 Dec) inside the range.
      {
        source: 'instagram',
        amount: 10000,
        period_start: '2026-12-20',
        period_end: '2026-12-29',
      },
      // Entirely before the range: ignored.
      {
        source: 'meta_ads',
        amount: 99999,
        period_start: '2026-10-01',
        period_end: '2026-10-31',
      },
    ];
    const spend = adSpendInRange(rows, RANGE30);
    expect(spend.bySource.meta_ads).toBe(30000);
    expect(spend.bySource.instagram).toBe(5000);
    expect(spend.total).toBe(35000);
    expect(spend.hasSpend.whatsapp).toBe(false);
  });

  it('counts undated rows in full and normalises the source', () => {
    const spend = adSpendInRange(
      [{ source: 'Facebook', amount: '2500' }],
      RANGE30
    );
    expect(spend.bySource.meta_ads).toBe(2500);
    expect(spend.hasSpend.meta_ads).toBe(true);
  });
});

describe('buildRoiReport', () => {
  const contacts: RoiContact[] = [
    // meta_ads cohort: 4 enquiries, 1 paid, 1 accepted-unpaid,
    // 1 quoted, 1 raw enquiry.
    {
      id: 'm1',
      source: 'meta_ads',
      source_detail: 'Wedding Dates',
      created_at: '2026-12-01',
    },
    {
      id: 'm2',
      source: 'meta_ads',
      source_detail: 'Wedding Dates',
      created_at: '2026-12-02',
    },
    {
      id: 'm3',
      referral_source: { source_type: 'ad', headline: 'Sale' },
      created_at: '2026-12-03',
    },
    { id: 'm4', source: 'meta_ads', created_at: '2026-12-04', score: 55 },
    // instagram: 2 enquiries, one call booked.
    {
      id: 'i1',
      source: 'instagram',
      created_at: '2026-12-05',
      call_booked: true,
    },
    { id: 'i2', source: 'IG DM', created_at: '2026-12-06' },
    // whatsapp: 1 enquiry, qualified by band.
    { id: 'w1', source: 'whatsapp', created_at: '2026-12-07', band: 'warm' },
    // Outside the cohort window.
    { id: 'old', source: 'meta_ads', created_at: '2026-10-01' },
  ];
  const quotations: RoiQuotation[] = [
    {
      id: 'q1',
      contact_id: 'm1',
      status: 'accepted',
      total: 100000,
      created_at: '2026-12-10',
    },
    {
      id: 'q2',
      contact_id: 'm2',
      status: 'accepted',
      total: '80000',
      created_at: '2026-12-11',
    },
    {
      id: 'q3',
      contact_id: 'm3',
      status: 'sent',
      total: 60000,
      created_at: '2026-12-12',
    },
    // Draft never counts as quoted.
    {
      id: 'q4',
      contact_id: 'i1',
      status: 'draft',
      total: 50000,
      created_at: '2026-12-12',
    },
    // Contact outside the cohort: excluded entirely.
    {
      id: 'q5',
      contact_id: 'old',
      status: 'accepted',
      total: 999999,
      created_at: '2026-12-12',
    },
    // No contact: revenue lands in Other, funnel untouched.
    {
      id: 'q6',
      contact_id: null,
      status: 'sent',
      total: 20000,
      created_at: '2026-12-12',
    },
  ];
  const payments: RoiPayment[] = [
    {
      id: 'p1',
      quotation_id: 'q1',
      amount: 50000,
      status: 'paid',
      paid_at: '2026-12-15',
    },
    { id: 'p2', quotation_id: 'q1', amount: 50000, status: 'pending' },
    { id: 'p3', quotation_id: 'q2', amount: 80000, status: 'overdue' },
  ];
  const adSpend: RoiAdSpend[] = [
    {
      source: 'meta_ads',
      amount: 20000,
      period_start: '2026-12-01',
      period_end: '2026-12-24',
    },
  ];

  const report = buildRoiReport({
    contacts,
    quotations,
    payments,
    adSpend,
    range: RANGE30,
  });
  const bySource = Object.fromEntries(report.rows.map((r) => [r.source, r]));

  it('returns all five sources, most enquiries first', () => {
    expect(report.rows.map((r) => r.source)).toEqual([
      'meta_ads',
      'instagram',
      'whatsapp',
      'website',
      'other',
    ]);
  });

  it('funnel is cumulative per source', () => {
    // m1 paid, m2 accepted, m3 quoted, m4 qualified (score).
    expect(bySource.meta_ads).toMatchObject({
      enquiries: 4,
      qualified: 4,
      calls: 3,
      quotes: 3,
      accepted: 2,
      paid: 1,
    });
    expect(bySource.instagram).toMatchObject({
      enquiries: 2,
      qualified: 1,
      calls: 1,
      quotes: 0,
      paid: 0,
    });
    expect(bySource.whatsapp).toMatchObject({
      enquiries: 1,
      qualified: 1,
      calls: 0,
    });
  });

  it('CPL, conversion and revenue per source', () => {
    expect(bySource.meta_ads.cpl).toBe(5000); // 20000 / 4
    expect(bySource.meta_ads.costPerPaid).toBe(20000);
    expect(bySource.meta_ads.conversionPct).toBe(25);
    expect(bySource.meta_ads.quoteRatePct).toBe(75);
    expect(bySource.meta_ads.acceptRatePct).toBe(66.7);
    expect(bySource.meta_ads.revenueQuoted).toBe(240000);
    expect(bySource.meta_ads.revenueCollected).toBe(50000);
    expect(bySource.meta_ads.roas).toBe(2.5);
    expect(bySource.meta_ads.avgCollectedPerPaid).toBe(50000);
  });

  it('no spend recorded -> CPL/ROAS null, not zero', () => {
    expect(bySource.instagram.hasSpend).toBe(false);
    expect(bySource.instagram.cpl).toBeNull();
    expect(bySource.instagram.roas).toBeNull();
    expect(bySource.instagram.conversionPct).toBe(0);
    expect(bySource.website.conversionPct).toBeNull();
  });

  it('contact-less quotation revenue goes to Other only', () => {
    expect(bySource.other.enquiries).toBe(0);
    expect(bySource.other.revenueQuoted).toBe(20000);
  });

  it('totals and funnel aggregate every source', () => {
    expect(report.totals).toMatchObject({
      label: 'All sources',
      enquiries: 7,
      qualified: 6,
      calls: 4,
      quotes: 3,
      accepted: 2,
      paid: 1,
      adSpend: 20000,
      revenueQuoted: 260000,
      revenueCollected: 50000,
    });
    expect(report.totals.cpl).toBe(2857.14);
    expect(report.funnel.map((f) => f.count)).toEqual([7, 6, 4, 3, 2, 1]);
    expect(report.funnel[5].pctOfEnquiries).toBe(14.3);
  });

  it('source_detail breakdown counts the cohort', () => {
    expect(report.details[0]).toEqual({
      source: 'meta_ads',
      detail: 'Wedding Dates',
      enquiries: 2,
    });
  });

  it('outcomes dated after the range end do not count', () => {
    const r = buildRoiReport({
      contacts: [{ id: 'c1', source: 'website', created_at: '2026-12-20' }],
      quotations: [
        {
          id: 'q',
          contact_id: 'c1',
          status: 'accepted',
          total: 1000,
          created_at: '2027-01-05',
        },
      ],
      range: RANGE30,
    });
    const web = r.rows.find((row) => row.source === 'website')!;
    expect(web.enquiries).toBe(1);
    expect(web.quotes).toBe(0);
    expect(web.revenueQuoted).toBe(0);
  });

  it('empty input produces a zeroed report, never NaN', () => {
    const r = buildRoiReport({ range: RANGE30 });
    expect(r.totals.enquiries).toBe(0);
    expect(r.totals.cpl).toBeNull();
    expect(r.totals.conversionPct).toBeNull();
    expect(r.rows).toHaveLength(5);
    expect(r.funnel.every((f) => f.count === 0)).toBe(true);
  });
});
