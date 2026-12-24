/**
 * Plan 3 ROI dashboard — pure logic.
 *
 * No I/O: the component (src/components/plan3/roi-dashboard.tsx)
 * loads contacts / quotations / payments / plan3_ad_spend rows and
 * hands them here. DB shapes: contacts.source + source_detail and
 * plan3_ad_spend from supabase/migrations/082_roi_source_tagging.sql,
 * plan3_quotations / plan3_payments from 079.
 *
 * Funnel (cumulative — reaching a later stage counts for every
 * earlier one, so a sent quotation implies qualified + call):
 *
 *   enquiry -> qualified -> call -> quote -> accept -> paid
 *
 * Signals, strongest wins per contact:
 *   enquiry    contact row exists (cohort = created in range)
 *   qualified  qualified flag/at, lead score >= 40 or band
 *              warm/hot, deal/pipeline stage text, or any later stage
 *   call       call_booked / call_at flag or stage text, or later
 *   quote      a non-draft quotation (sent/viewed/accepted/…)
 *   accept     an accepted quotation
 *   paid       a paid payment (via its quotation, or contact_id)
 *
 * Money: revenueQuoted sums non-draft quotation totals for the
 * cohort; revenueCollected sums paid payments. Ad spend rows are
 * prorated by how many of their period days overlap the range.
 * CPL / ROAS are null (render "—") when they would be invented:
 * no spend recorded, or no enquiries to divide by.
 */

import { round2 } from './core';

// ------------------------------------------------------------------
// Sources
// ------------------------------------------------------------------

export const ROI_SOURCES = [
  'whatsapp',
  'instagram',
  'meta_ads',
  'website',
  'other',
] as const;
export type RoiSource = (typeof ROI_SOURCES)[number];

export const SOURCE_LABELS: Record<RoiSource, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  meta_ads: 'Meta Ads',
  website: 'Website',
  other: 'Other / untagged',
};

const SOURCE_ALIASES: Record<string, RoiSource> = {
  whatsapp: 'whatsapp',
  wa: 'whatsapp',
  'whats-app': 'whatsapp',
  instagram: 'instagram',
  ig: 'instagram',
  insta: 'instagram',
  'instagram-dm': 'instagram',
  'ig-dm': 'instagram',
  meta_ads: 'meta_ads',
  'meta-ads': 'meta_ads',
  meta: 'meta_ads',
  facebook: 'meta_ads',
  fb: 'meta_ads',
  'facebook-ads': 'meta_ads',
  ads: 'meta_ads',
  ad: 'meta_ads',
  ctwa: 'meta_ads',
  'click-to-whatsapp': 'meta_ads',
  'click-to-whatsapp-ad': 'meta_ads',
  website: 'website',
  web: 'website',
  site: 'website',
  google: 'website',
  'google-search': 'website',
  landing: 'website',
  'landing-page': 'website',
  other: 'other',
  referral: 'other',
  walkin: 'other',
  'walk-in': 'other',
  phone: 'other',
  call: 'other',
  manual: 'other',
  unknown: 'other',
};

/**
 * Normalise any stored / free-text source value to a RoiSource.
 * Accepts the contacts.source column, legacy free text ("IG DM",
 * "Meta Ads"), or a referral_source JSONB object (063): a
 * Click-to-WhatsApp referral payload means meta_ads. Pass the
 * referral payload as the second argument when the column itself
 * is empty (pre-082 rows). Anything unrecognised -> 'other'.
 */
export function normalizeSource(raw: unknown, referral?: unknown): RoiSource {
  if (typeof raw === 'string') {
    const key = raw
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-');
    if (key) {
      if ((ROI_SOURCES as readonly string[]).includes(key.replace(/-/g, '_'))) {
        return key.replace(/-/g, '_') as RoiSource;
      }
      const alias =
        SOURCE_ALIASES[key] ?? SOURCE_ALIASES[key.replace(/-/g, '_')];
      if (alias) return alias;
      if (key.includes('instagram') || key === 'ig') return 'instagram';
      if (key.includes('meta') || key.includes('facebook')) return 'meta_ads';
      if (key.includes('whatsapp')) return 'whatsapp';
      if (key.includes('web') || key.includes('google')) return 'website';
      return 'other';
    }
  }
  if (raw && typeof raw === 'object') return 'meta_ads';
  if (referral && typeof referral === 'object') return 'meta_ads';
  if (typeof referral === 'string' && referral.trim()) return 'meta_ads';
  return 'other';
}

// ------------------------------------------------------------------
// Date ranges
// ------------------------------------------------------------------

export type RoiRangePreset = '7d' | '30d' | '90d' | 'custom';

export interface RoiDateRange {
  preset: RoiRangePreset;
  /** Inclusive first day, 'YYYY-MM-DD'. */
  startKey: string;
  /** Inclusive last day, 'YYYY-MM-DD'. */
  endKey: string;
  /** Inclusive day count. */
  days: number;
  /** True when a custom range was invalid and 30d was substituted. */
  fallback: boolean;
}

const DAY_MS = 86_400_000;

function dayKeyOf(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (
    d.getUTCFullYear() !== +m[1] ||
    d.getUTCMonth() !== +m[2] - 1 ||
    d.getUTCDate() !== +m[3]
  ) {
    return null;
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function keyToMs(key: string): number {
  return Date.parse(`${key}T00:00:00Z`);
}

/**
 * Resolve a preset to an inclusive day range ending today (UTC day
 * of `now`). '7d' = today + previous 6 days. Custom ranges accept
 * 'YYYY-MM-DD' strings in either order; invalid custom input falls
 * back to 30d with `fallback: true` so the UI can say so.
 */
export function resolveDateRange(
  preset: RoiRangePreset,
  now: Date = new Date(),
  custom?: { start?: string | null; end?: string | null }
): RoiDateRange {
  const todayKey = dayKeyOf(now);
  if (preset === 'custom') {
    const a = parseKey(custom?.start);
    const b = parseKey(custom?.end);
    if (a && b) {
      const [startKey, endKey] = a <= b ? [a, b] : [b, a];
      return {
        preset,
        startKey,
        endKey,
        days: Math.round((keyToMs(endKey) - keyToMs(startKey)) / DAY_MS) + 1,
        fallback: false,
      };
    }
    const fb = resolveDateRange('30d', now);
    return { ...fb, preset: 'custom', fallback: true };
  }
  const days = preset === '7d' ? 7 : preset === '90d' ? 90 : 30;
  const startKey = dayKeyOf(new Date(keyToMs(todayKey) - (days - 1) * DAY_MS));
  return { preset, startKey, endKey: todayKey, days, fallback: false };
}

/** Is an ISO timestamp / date string inside the range (by day)? */
export function inRange(
  value: string | null | undefined,
  range: RoiDateRange
): boolean {
  const key = parseKey(value);
  if (!key) return false;
  return key >= range.startKey && key <= range.endKey;
}

/** On/before the range end (cohort outcomes may predate nothing). */
function notAfterRange(
  value: string | null | undefined,
  range: RoiDateRange
): boolean {
  const key = parseKey(value);
  if (!key) return true; // undated rows still count for the cohort
  return key <= range.endKey;
}

// ------------------------------------------------------------------
// Row shapes (subset of columns; extra fields are ignored)
// ------------------------------------------------------------------

export interface RoiContact {
  id: string;
  source?: string | null;
  source_detail?: string | null;
  referral_source?: unknown;
  created_at?: string | null;
  /** Optional explicit stage signals (future columns / deal stage). */
  qualified?: boolean | null;
  qualified_at?: string | null;
  call_booked?: boolean | null;
  call_at?: string | null;
  lead_score?: number | string | null;
  score?: number | string | null;
  band?: string | null;
  stage?: string | null;
  deal_stage?: string | null;
  status?: string | null;
}

export interface RoiQuotation {
  id: string;
  contact_id?: string | null;
  status?: string | null;
  total?: number | string | null;
  created_at?: string | null;
}

export interface RoiPayment {
  id: string;
  quotation_id?: string | null;
  contact_id?: string | null;
  amount?: number | string | null;
  status?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
}

export interface RoiAdSpend {
  id?: string;
  source?: string | null;
  amount?: number | string | null;
  period_start?: string | null;
  period_end?: string | null;
  campaign_name?: string | null;
}

// ------------------------------------------------------------------
// Funnel
// ------------------------------------------------------------------

export const FUNNEL_STAGES = [
  'enquiry',
  'qualified',
  'call',
  'quote',
  'accept',
  'paid',
] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];

export const STAGE_LABELS: Record<FunnelStage, string> = {
  enquiry: 'Enquiries',
  qualified: 'Qualified',
  call: 'Call booked',
  quote: 'Quote sent',
  accept: 'Accepted',
  paid: 'Paid',
};

/** Stage rank 0–5 from free-text pipeline/deal stage names. */
export function stageRankFromText(text: string | null | undefined): number {
  const t = (text ?? '').trim().toLowerCase();
  if (!t) return 0;
  if (/disqualified|unqualified|lost|junk|spam/.test(t)) return 0;
  if (/paid|won|closed/.test(t)) return 5;
  if (/accept|confirmed|advance/.test(t)) return 4;
  if (/quote|quotation|proposal|estimate/.test(t)) return 3;
  // Before bare "booked": "Call Booked" is a call, "Booked" is a win.
  if (/call|meeting|consult|appointment|demo/.test(t)) return 2;
  if (/booked|booking/.test(t)) return 4;
  if (/qualified|hot|warm|interested/.test(t)) return 1;
  return 0;
}

function num(v: number | string | null | undefined): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

const SENT_QUOTE_STATUSES = new Set([
  'sent',
  'viewed',
  'accepted',
  'declined',
  'expired',
]);

/**
 * Highest funnel stage (0–5) one contact reached, given their
 * quotations and whether any payment of theirs is paid.
 */
export function contactStageRank(
  contact: RoiContact,
  quotations: RoiQuotation[] = [],
  hasPaidPayment = false
): number {
  let rank = 0;
  const score = num(contact.lead_score ?? contact.score);
  const band = (contact.band ?? '').trim().toLowerCase();
  if (
    contact.qualified ||
    contact.qualified_at ||
    score >= 40 ||
    band === 'warm' ||
    band === 'hot'
  ) {
    rank = Math.max(rank, 1);
  }
  if (contact.call_booked || contact.call_at) rank = Math.max(rank, 2);
  rank = Math.max(
    rank,
    stageRankFromText(contact.stage),
    stageRankFromText(contact.deal_stage)
  );
  for (const q of quotations) {
    const s = (q.status ?? '').trim().toLowerCase();
    if (s === 'accepted') rank = Math.max(rank, 4);
    else if (SENT_QUOTE_STATUSES.has(s)) rank = Math.max(rank, 3);
  }
  if (hasPaidPayment) rank = 5;
  return rank;
}

// ------------------------------------------------------------------
// Ad spend proration
// ------------------------------------------------------------------

/**
 * Spend attributable to the range, per source. A row covering
 * period_start..period_end contributes amount × (overlapping days /
 * period days). Undated rows count in full. `hasSpend` records
 * whether any row touched the range (even a 0-amount row), so CPL
 * can distinguish "spend was 0" from "no spend recorded".
 */
export function adSpendInRange(
  rows: RoiAdSpend[] = [],
  range: RoiDateRange
): {
  bySource: Record<RoiSource, number>;
  hasSpend: Record<RoiSource, boolean>;
  total: number;
} {
  const bySource = Object.fromEntries(ROI_SOURCES.map((s) => [s, 0])) as Record<
    RoiSource,
    number
  >;
  const hasSpend = Object.fromEntries(
    ROI_SOURCES.map((s) => [s, false])
  ) as Record<RoiSource, boolean>;

  for (const row of rows) {
    const source = normalizeSource(row.source);
    const amount = Math.max(0, num(row.amount));
    const start = parseKey(row.period_start);
    const end = parseKey(row.period_end) ?? start;
    if (!start || !end) {
      bySource[source] = round2(bySource[source] + amount);
      hasSpend[source] = true;
      continue;
    }
    const [pStart, pEnd] = start <= end ? [start, end] : [end, start];
    const overlapStart = pStart > range.startKey ? pStart : range.startKey;
    const overlapEnd = pEnd < range.endKey ? pEnd : range.endKey;
    if (overlapStart > overlapEnd) continue;
    const periodDays =
      Math.round((keyToMs(pEnd) - keyToMs(pStart)) / DAY_MS) + 1;
    const overlapDays =
      Math.round((keyToMs(overlapEnd) - keyToMs(overlapStart)) / DAY_MS) + 1;
    bySource[source] = round2(
      bySource[source] + (amount * overlapDays) / periodDays
    );
    hasSpend[source] = true;
  }
  const total = round2(ROI_SOURCES.reduce((s, k) => s + bySource[k], 0));
  return { bySource, hasSpend, total };
}

// ------------------------------------------------------------------
// Report
// ------------------------------------------------------------------

export interface RoiSourceRow {
  source: RoiSource;
  label: string;
  enquiries: number;
  qualified: number;
  calls: number;
  quotes: number;
  accepted: number;
  paid: number;
  /** paid / enquiries, percent 0–100 (1dp); null when no enquiries. */
  conversionPct: number | null;
  /** quotes / enquiries, percent; null when no enquiries. */
  quoteRatePct: number | null;
  /** accepted / quotes, percent; null when no quotes. */
  acceptRatePct: number | null;
  adSpend: number;
  hasSpend: boolean;
  /** adSpend / enquiries; null when no spend recorded or no enquiries. */
  cpl: number | null;
  /** adSpend / paid; null when no spend recorded or nobody paid. */
  costPerPaid: number | null;
  revenueQuoted: number;
  revenueCollected: number;
  /** revenueCollected / adSpend; null when no spend recorded. */
  roas: number | null;
  /** revenueCollected / paid; null when nobody paid. */
  avgCollectedPerPaid: number | null;
}

export interface RoiReport {
  range: RoiDateRange;
  /** All five sources, most enquiries first. */
  rows: RoiSourceRow[];
  totals: RoiSourceRow;
  /** Funnel counts across all sources, in stage order. */
  funnel: {
    stage: FunnelStage;
    label: string;
    count: number;
    pctOfEnquiries: number | null;
  }[];
  /** Top source_detail values in the cohort, most enquiries first. */
  details: { source: RoiSource; detail: string; enquiries: number }[];
}

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function finalizeRow(
  base: Omit<
    RoiSourceRow,
    | 'conversionPct'
    | 'quoteRatePct'
    | 'acceptRatePct'
    | 'cpl'
    | 'costPerPaid'
    | 'roas'
    | 'avgCollectedPerPaid'
  >
): RoiSourceRow {
  return {
    ...base,
    adSpend: round2(base.adSpend),
    revenueQuoted: round2(base.revenueQuoted),
    revenueCollected: round2(base.revenueCollected),
    conversionPct: pct(base.paid, base.enquiries),
    quoteRatePct: pct(base.quotes, base.enquiries),
    acceptRatePct: pct(base.accepted, base.quotes),
    cpl:
      base.hasSpend && base.enquiries > 0
        ? round2(base.adSpend / base.enquiries)
        : null,
    costPerPaid:
      base.hasSpend && base.paid > 0 ? round2(base.adSpend / base.paid) : null,
    roas:
      base.hasSpend && base.adSpend > 0
        ? Math.round((base.revenueCollected / base.adSpend) * 100) / 100
        : null,
    avgCollectedPerPaid:
      base.paid > 0 ? round2(base.revenueCollected / base.paid) : null,
  };
}

/**
 * Build the per-source ROI report for a date range.
 *
 * Cohort: contacts created inside the range are the enquiries;
 * their quotations/payments count as outcomes when dated on/before
 * the range end (a quote sent after the range doesn't rewrite
 * history). Quotations/payments with no contact are attributed to
 * 'other' revenue only — they never inflate funnel counts.
 */
export function buildRoiReport(input: {
  contacts?: RoiContact[];
  quotations?: RoiQuotation[];
  payments?: RoiPayment[];
  adSpend?: RoiAdSpend[];
  range: RoiDateRange;
}): RoiReport {
  const { range } = input;
  const contacts = (input.contacts ?? []).filter((c) =>
    inRange(c.created_at, range)
  );
  const quotations = (input.quotations ?? []).filter((q) =>
    notAfterRange(q.created_at, range)
  );
  const payments = (input.payments ?? []).filter(
    (p) =>
      (p.status ?? '').trim().toLowerCase() === 'paid' &&
      notAfterRange(p.paid_at ?? p.created_at, range)
  );

  const quoteById = new Map(quotations.map((q) => [q.id, q]));
  const quotesByContact = new Map<string, RoiQuotation[]>();
  for (const q of quotations) {
    if (!q.contact_id) continue;
    const list = quotesByContact.get(q.contact_id) ?? [];
    list.push(q);
    quotesByContact.set(q.contact_id, list);
  }

  // Paid payments -> owning contact (direct, else via quotation).
  const paidContactIds = new Set<string>();
  const collectedByContact = new Map<string, number>();
  let unattributedCollected = 0;
  for (const p of payments) {
    const contactId =
      p.contact_id ??
      (p.quotation_id ? quoteById.get(p.quotation_id)?.contact_id : null) ??
      null;
    const amount = Math.max(0, num(p.amount));
    if (contactId) {
      paidContactIds.add(contactId);
      collectedByContact.set(
        contactId,
        (collectedByContact.get(contactId) ?? 0) + amount
      );
    } else {
      unattributedCollected += amount;
    }
  }

  const spend = adSpendInRange(input.adSpend ?? [], range);

  type Acc = ReturnType<typeof emptyAcc>;
  function emptyAcc(source: RoiSource) {
    return {
      source,
      label: SOURCE_LABELS[source],
      enquiries: 0,
      qualified: 0,
      calls: 0,
      quotes: 0,
      accepted: 0,
      paid: 0,
      adSpend: spend.bySource[source],
      hasSpend: spend.hasSpend[source],
      revenueQuoted: 0,
      revenueCollected: 0,
    };
  }
  const accs = new Map<RoiSource, Acc>(
    ROI_SOURCES.map((s) => [s, emptyAcc(s)])
  );
  const cohortIds = new Set(contacts.map((c) => c.id));
  const detailCounts = new Map<
    string,
    { source: RoiSource; detail: string; enquiries: number }
  >();

  for (const contact of contacts) {
    const source = normalizeSource(contact.source, contact.referral_source);
    const acc = accs.get(source)!;
    const ownQuotes = quotesByContact.get(contact.id) ?? [];
    const rank = contactStageRank(
      contact,
      ownQuotes,
      paidContactIds.has(contact.id)
    );
    acc.enquiries += 1;
    if (rank >= 1) acc.qualified += 1;
    if (rank >= 2) acc.calls += 1;
    if (rank >= 3) acc.quotes += 1;
    if (rank >= 4) acc.accepted += 1;
    if (rank >= 5) acc.paid += 1;
    for (const q of ownQuotes) {
      const s = (q.status ?? '').trim().toLowerCase();
      if (SENT_QUOTE_STATUSES.has(s)) {
        acc.revenueQuoted += Math.max(0, num(q.total));
      }
    }
    acc.revenueCollected += collectedByContact.get(contact.id) ?? 0;

    const detail = (contact.source_detail ?? '').trim();
    if (detail) {
      const key = `${source} ${detail.toLowerCase()}`;
      const entry = detailCounts.get(key) ?? { source, detail, enquiries: 0 };
      entry.enquiries += 1;
      detailCounts.set(key, entry);
    }
  }

  // Revenue with no cohort contact: quoted totals for contact-less
  // quotations and collected for unattributed payments land in
  // 'other'; quotations of contacts outside the cohort are excluded
  // entirely (they belong to another period's cohort).
  const other = accs.get('other')!;
  for (const q of quotations) {
    if (q.contact_id && cohortIds.has(q.contact_id)) continue;
    if (q.contact_id) continue;
    const s = (q.status ?? '').trim().toLowerCase();
    if (SENT_QUOTE_STATUSES.has(s)) {
      other.revenueQuoted += Math.max(0, num(q.total));
    }
  }
  other.revenueCollected += unattributedCollected;

  const order = new Map(ROI_SOURCES.map((s, i) => [s, i]));
  const rows = [...accs.values()]
    .map(finalizeRow)
    .sort(
      (a, b) =>
        b.enquiries - a.enquiries ||
        (order.get(a.source) ?? 0) - (order.get(b.source) ?? 0)
    );

  const totals = finalizeRow({
    source: 'other',
    label: 'All sources',
    enquiries: rows.reduce((s, r) => s + r.enquiries, 0),
    qualified: rows.reduce((s, r) => s + r.qualified, 0),
    calls: rows.reduce((s, r) => s + r.calls, 0),
    quotes: rows.reduce((s, r) => s + r.quotes, 0),
    accepted: rows.reduce((s, r) => s + r.accepted, 0),
    paid: rows.reduce((s, r) => s + r.paid, 0),
    adSpend: spend.total,
    hasSpend: ROI_SOURCES.some((s) => spend.hasSpend[s]),
    revenueQuoted: rows.reduce((s, r) => s + r.revenueQuoted, 0),
    revenueCollected: rows.reduce((s, r) => s + r.revenueCollected, 0),
  });

  const funnelCounts: Record<FunnelStage, number> = {
    enquiry: totals.enquiries,
    qualified: totals.qualified,
    call: totals.calls,
    quote: totals.quotes,
    accept: totals.accepted,
    paid: totals.paid,
  };
  const funnel = FUNNEL_STAGES.map((stage) => ({
    stage,
    label: STAGE_LABELS[stage],
    count: funnelCounts[stage],
    pctOfEnquiries: pct(funnelCounts[stage], totals.enquiries),
  }));

  const details = [...detailCounts.values()]
    .sort(
      (a, b) => b.enquiries - a.enquiries || a.detail.localeCompare(b.detail)
    )
    .slice(0, 8);

  return { range, rows, totals, funnel, details };
}
