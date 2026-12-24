/**
 * Plan 3 "Studio OS" — pure business logic.
 *
 * No I/O, no Supabase, no Date.now() surprises: every function is
 * deterministic given its inputs (pass `fromDate`/`now` explicitly
 * in tests and cron jobs). DB shapes live in
 * supabase/migrations/079_plan3_studio_os.sql; field names here are
 * camelCase, with DB-column aliases noted where they differ.
 */

// ------------------------------------------------------------------
// Shared helpers / types
// ------------------------------------------------------------------

export const QUOTATION_STATUSES = [
  'draft',
  'sent',
  'viewed',
  'accepted',
  'declined',
  'expired',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'paid',
  'overdue',
  'cancelled',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DATE_HOLD_STATUSES = ['hold', 'booked', 'blocked'] as const;
export type DateHoldStatus = (typeof DATE_HOLD_STATUSES)[number];

export const FOLLOWUP_KINDS = [
  'quote_sent',
  'quote_viewed',
  'payment_due',
  'event_reminder',
  'review_request',
  'reactivation',
  'generic',
] as const;
export type FollowupKind = (typeof FOLLOWUP_KINDS)[number];

export type LeadBand = 'hot' | 'warm' | 'cold';

/** Round to 2dp (paise/cents), avoiding -0. */
export function round2(n: number): number {
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return r === 0 ? 0 : r;
}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : fallback;
}

const DAY_MS = 86_400_000;

/**
 * Normalise a Date / ISO string / 'YYYY-MM-DD' to a UTC-midnight Date
 * for its calendar day. Returns null for missing/invalid input.
 * Date-only strings are taken as-is (no timezone shifting).
 */
export function parseDay(input: Date | string | null | undefined): Date | null {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return new Date(
      Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate())
    );
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    // Reject overflow dates like 2027-02-31 rolling into March.
    if (
      d.getUTCFullYear() !== +m[1] ||
      d.getUTCMonth() !== +m[2] - 1 ||
      d.getUTCDate() !== +m[3]
    ) {
      return null;
    }
    return d;
  }
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? null : parseDay(d);
}

/** Format a UTC-midnight Date as 'YYYY-MM-DD'. */
export function formatDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}

// ------------------------------------------------------------------
// quoteTotals
// ------------------------------------------------------------------

export interface QuoteItem {
  label?: string;
  /** Quantity (default 1). `quantity` is accepted as an alias. */
  qty?: number;
  quantity?: number;
  /** Price per unit. `price` is accepted as an alias. */
  unitPrice?: number;
  price?: number;
  /** Explicit line total; wins over qty × unitPrice when present. */
  amount?: number;
}

export interface QuoteTotals {
  /** Per-line totals, same order as the input items. */
  lineTotals: number[];
  subtotal: number;
  /** Discount amount (DB column: discount). */
  discountAmount: number;
  discount: number;
  taxable: number;
  /** Tax amount on (subtotal − discount) (DB column: tax). */
  taxAmount: number;
  tax: number;
  total: number;
}

/**
 * Totals for a quotation. Discount % is clamped to 0–100, tax % to
 * >= 0, and the total never goes below 0. All money is rounded to
 * 2dp at each step so the stored columns add up exactly.
 */
export function quoteTotals(
  items: QuoteItem[] | null | undefined,
  discountPct = 0,
  taxPct = 0
): QuoteTotals {
  const lineTotals = (items ?? []).map((item) => {
    if (item == null) return 0;
    if (item.amount != null) return round2(num(item.amount));
    const qty = num(item.qty ?? item.quantity, 1);
    const unit = num(item.unitPrice ?? item.price);
    return round2(qty * unit);
  });
  const subtotal = round2(lineTotals.reduce((s, v) => s + v, 0));
  const dPct = Math.min(100, Math.max(0, num(discountPct)));
  const tPct = Math.max(0, num(taxPct));
  const discountAmount = round2((subtotal * dPct) / 100);
  const taxable = round2(subtotal - discountAmount);
  const taxAmount = round2((Math.max(0, taxable) * tPct) / 100);
  const total = Math.max(0, round2(taxable + taxAmount));
  return {
    lineTotals,
    subtotal,
    discountAmount,
    discount: discountAmount,
    taxable,
    taxAmount,
    tax: taxAmount,
    total,
  };
}

// ------------------------------------------------------------------
// paymentSchedule — advance / mid / final installments
// ------------------------------------------------------------------

export interface PaymentInstallment {
  kind: 'advance' | 'mid' | 'final';
  label: string;
  pct: number;
  amount: number;
  /** 'YYYY-MM-DD' (DB column: due_date). */
  dueDate: string;
}

export interface PaymentScheduleOptions {
  /** Booking/quote-acceptance date the advance is due (default today). */
  fromDate?: Date | string;
  advancePct?: number; // default 30
  midPct?: number; // default 40 (final takes the remainder)
}

/**
 * Split `total` into advance (30%, due on booking), mid (40%) and
 * final (remainder, so installments always sum to the total).
 *
 * Due dates scale with how far away the event is:
 *  - >= 60 days out: mid 30 days before the event, final 7 days before.
 *  - 14–59 days:     mid halfway there, final 3 days before.
 *  - < 14 days:      mid halfway there, final on the event date.
 *  - Past/unknown event date: everything is due on `fromDate`.
 * Due dates are always non-decreasing and never after the event.
 */
export function paymentSchedule(
  total: number,
  eventDate?: Date | string | null,
  options: PaymentScheduleOptions = {}
): PaymentInstallment[] {
  const amount = Math.max(0, round2(num(total)));
  const from = parseDay(options.fromDate) ?? parseDay(new Date())!;
  const event = parseDay(eventDate);

  const advancePct = Math.min(100, Math.max(0, num(options.advancePct, 30)));
  const midPct = Math.min(
    100 - advancePct,
    Math.max(0, num(options.midPct, 40))
  );
  const finalPct = round2(100 - advancePct - midPct);

  const advanceAmt = round2((amount * advancePct) / 100);
  const midAmt = round2((amount * midPct) / 100);
  const finalAmt = round2(amount - advanceAmt - midAmt);

  let midDue = from;
  let finalDue = from;
  if (event && event.getTime() > from.getTime()) {
    const daysUntil = Math.round((event.getTime() - from.getTime()) / DAY_MS);
    if (daysUntil >= 60) {
      midDue = addDays(event, -30);
      finalDue = addDays(event, -7);
    } else if (daysUntil >= 14) {
      midDue = addDays(from, Math.floor(daysUntil / 2));
      finalDue = addDays(event, -3);
    } else {
      midDue = addDays(from, Math.ceil(daysUntil / 2));
      finalDue = event;
    }
    // Keep ordering sane even for odd inputs.
    if (midDue.getTime() < from.getTime()) midDue = from;
    if (finalDue.getTime() < midDue.getTime()) finalDue = midDue;
    if (finalDue.getTime() > event.getTime()) finalDue = event;
  }

  return [
    {
      kind: 'advance',
      label: 'Advance',
      pct: advancePct,
      amount: advanceAmt,
      dueDate: formatDay(from),
    },
    {
      kind: 'mid',
      label: 'Mid payment',
      pct: midPct,
      amount: midAmt,
      dueDate: formatDay(midDue),
    },
    {
      kind: 'final',
      label: 'Final payment',
      pct: finalPct,
      amount: finalAmt,
      dueDate: formatDay(finalDue),
    },
  ];
}

// ------------------------------------------------------------------
// dateConflict — is a date already held/booked/blocked?
// ------------------------------------------------------------------

export interface DateHoldLike {
  event_date?: string | null;
  eventDate?: string | null;
  date?: string | null;
  status?: string | null;
  expires_at?: string | null;
  expiresAt?: string | null;
}

/**
 * Holds that block `date`: 'booked' and 'blocked' always block;
 * 'hold' blocks only while unexpired (expires_at null = no expiry).
 * Unknown statuses are ignored.
 */
export function findDateConflicts(
  existing: DateHoldLike[] | null | undefined,
  date: Date | string,
  options: { now?: Date | string } = {}
): DateHoldLike[] {
  const target = parseDay(date);
  if (!target || !existing) return [];
  const targetDay = formatDay(target);
  const now = options.now ? new Date(options.now) : new Date();
  return existing.filter((hold) => {
    const holdDay = parseDay(hold.event_date ?? hold.eventDate ?? hold.date);
    if (!holdDay || formatDay(holdDay) !== targetDay) return false;
    const status = (hold.status ?? 'hold').toLowerCase();
    if (status === 'booked' || status === 'blocked') return true;
    if (status !== 'hold') return false;
    const expires = hold.expires_at ?? hold.expiresAt;
    if (!expires) return true;
    const exp = new Date(expires);
    return Number.isNaN(exp.getTime()) || exp.getTime() > now.getTime();
  });
}

/** True when `date` is already booked/blocked/actively held. */
export function dateConflict(
  existing: DateHoldLike[] | null | undefined,
  date: Date | string,
  options: { now?: Date | string } = {}
): boolean {
  return findDateConflicts(existing, date, options).length > 0;
}

// ------------------------------------------------------------------
// leadScore
// ------------------------------------------------------------------

export interface LeadScoreInput {
  budget?: number | null;
  /** Account minimum budget (plan3_settings.min_budget). */
  minBudget?: number | null;
  /** Event date known? Pass true, or the date itself. */
  hasDate?: boolean | Date | string | null;
  city?: string | null;
  guests?: number | null;
  /** Replied quickly: true, or minutes-to-first-reply (<= 60 counts). */
  repliedFast?: boolean | number | null;
}

export interface LeadScore {
  score: number; // 0–100
  band: LeadBand; // hot >= 70, warm >= 40, else cold
  reasons: string[];
  summary: string;
}

/**
 * Score a lead 0–100 from budget fit (max 35), date known (20),
 * fast reply (20), guest count (15) and city known (10).
 */
export function leadScore(input: LeadScoreInput = {}): LeadScore {
  const reasons: string[] = [];
  let score = 0;

  const budget = input.budget != null ? num(input.budget) : null;
  const minBudget = input.minBudget != null ? num(input.minBudget) : null;
  if (budget != null && budget > 0 && minBudget != null && minBudget > 0) {
    if (budget >= minBudget * 2) {
      score += 35;
      reasons.push('Budget is 2x+ the minimum budget');
    } else if (budget >= minBudget) {
      score += 30;
      reasons.push('Budget meets the minimum budget');
    } else if (budget >= minBudget * 0.7) {
      score += 18;
      reasons.push('Budget is close to the minimum budget');
    } else {
      score += 8;
      reasons.push('Budget is below the minimum budget');
    }
  } else if (budget != null && budget > 0) {
    score += 20;
    reasons.push('Budget shared');
  } else {
    reasons.push('Budget not shared yet');
  }

  const hasDate =
    input.hasDate === true ||
    (typeof input.hasDate === 'string' && input.hasDate.trim() !== '') ||
    input.hasDate instanceof Date;
  if (hasDate) {
    score += 20;
    reasons.push('Event date is known');
  } else {
    reasons.push('Event date not fixed yet');
  }

  const repliedFast =
    input.repliedFast === true ||
    (typeof input.repliedFast === 'number' && input.repliedFast <= 60);
  if (repliedFast) {
    score += 20;
    reasons.push('Replied quickly');
  }

  const guests = input.guests != null ? num(input.guests) : null;
  if (guests != null && guests > 0) {
    if (guests >= 500) {
      score += 15;
      reasons.push('Large guest count (500+)');
    } else if (guests >= 200) {
      score += 12;
      reasons.push('Good guest count (200+)');
    } else if (guests >= 50) {
      score += 8;
      reasons.push('Guest count shared (50+)');
    } else {
      score += 5;
      reasons.push('Small guest count');
    }
  }

  if (input.city && input.city.trim() !== '') {
    score += 10;
    reasons.push(`City known (${input.city.trim()})`);
  }

  score = Math.min(100, Math.max(0, Math.round(score)));
  const band: LeadBand = score >= 70 ? 'hot' : score >= 40 ? 'warm' : 'cold';
  const summary = `${band[0].toUpperCase()}${band.slice(1)} lead (${score}/100): ${reasons.join('; ')}.`;
  return { score, band, reasons, summary };
}

// ------------------------------------------------------------------
// followupPlan
// ------------------------------------------------------------------

export interface PlannedFollowup {
  kind: string;
  /** ISO timestamp, 10:00 IST on the due day (DB column: due_at). */
  dueAt: string;
  offsetDays: number;
  message: string;
  /** Cancel remaining steps if the contact replies (DB: stop_on_reply). */
  stopOnReply: boolean;
}

const FOLLOWUP_TEMPLATES: Record<
  string,
  { offsetDays: number; message: string }[]
> = {
  // Anchor: day the quotation was sent.
  quote_sent: [
    {
      offsetDays: 1,
      message:
        'Hi! Just checking you received the quotation. Happy to walk you through it or adjust anything — what did you think?',
    },
    {
      offsetDays: 3,
      message:
        'Hi! Your event date is still open with us for now. Want me to hold it while you decide on the quotation?',
    },
    {
      offsetDays: 7,
      message:
        'Hi! Last check-in from my side on the quotation. If the budget needs tweaking, tell me your range and I will rework it.',
    },
  ],
  // Anchor: day the quotation was first viewed.
  quote_viewed: [
    {
      offsetDays: 1,
      message:
        'Hi! Saw you had a look at the quotation. Any questions on the packages or pricing? I can customise it for you.',
    },
    {
      offsetDays: 3,
      message:
        'Hi! Dates for the season are filling up. Shall I block your date with a small advance so it stays reserved?',
    },
  ],
  // Anchor: the payment due date.
  payment_due: [
    {
      offsetDays: -3,
      message:
        'Hi! Friendly reminder — your next payment is due in 3 days. I will share the payment link here for easy payment.',
    },
    {
      offsetDays: 0,
      message:
        'Hi! Your payment is due today. Please let me know once done, or if you need a day or two more.',
    },
    {
      offsetDays: 2,
      message:
        'Hi! The payment due 2 days ago is still pending. Please clear it today so your booking and date stay confirmed.',
    },
  ],
  // Anchor: the event date.
  event_reminder: [
    {
      offsetDays: -7,
      message:
        'Hi! One week to go for your event. Our team is on it — please share any last changes in guest count or timings.',
    },
    {
      offsetDays: -1,
      message:
        'Hi! Tomorrow is the big day. Our team will reach as planned — please keep one contact person available for coordination.',
    },
  ],
  // Anchor: the event date (ask after the event).
  review_request: [
    {
      offsetDays: 1,
      message:
        'Hi! Hope you loved the event. How would you rate our work out of 5? Your feedback means a lot to us.',
    },
    {
      offsetDays: 4,
      message:
        'Hi! Just a gentle reminder to share your rating/feedback when you get a moment. Thank you!',
    },
  ],
  // Anchor: campaign start. Opted-in contacts only (see
  // reactivationEligible); always stop on reply.
  reactivation: [
    {
      offsetDays: 0,
      message:
        'Hi! We spoke earlier about your event. Dates for the coming season are open — want a fresh quotation for your date?',
    },
    {
      offsetDays: 14,
      message:
        'Hi! Last message from my side — if you are planning an event this season, reply here and I will share options and pricing.',
    },
  ],
  generic: [
    {
      offsetDays: 2,
      message:
        'Hi! Just following up on our conversation. Let me know how you would like to take this forward.',
    },
    {
      offsetDays: 5,
      message:
        'Hi! Checking in once more — happy to answer any questions or share a quotation for your date.',
    },
  ],
};

/**
 * Follow-up sequence for a kind, anchored at `fromDate` (sent date /
 * viewed date / payment due date / event date, per kind — see
 * templates above). Unknown kinds fall back to the generic sequence
 * but keep their kind label. Due times are 10:00 IST (04:30 UTC).
 */
export function followupPlan(
  kind: string,
  fromDate: Date | string = new Date()
): PlannedFollowup[] {
  const anchor = parseDay(fromDate) ?? parseDay(new Date())!;
  const key = (kind || 'generic').toLowerCase();
  const steps = FOLLOWUP_TEMPLATES[key] ?? FOLLOWUP_TEMPLATES.generic;
  return steps.map((step) => {
    const due = addDays(anchor, step.offsetDays);
    due.setUTCHours(4, 30, 0, 0); // 10:00 IST
    return {
      kind: key,
      dueAt: due.toISOString(),
      offsetDays: step.offsetDays,
      message: step.message,
      stopOnReply: true,
    };
  });
}

// ------------------------------------------------------------------
// reviewRoute
// ------------------------------------------------------------------

export interface ReviewRoute {
  route: 'google' | 'private_feedback';
  /** DB status to store on plan3_reviews. */
  status: 'received' | 'private_feedback';
  sendGoogleReview: boolean;
  askReferral: boolean;
  message: string;
}

/**
 * Route a 1–5 rating: 4–5 stars get the Google review link plus a
 * referral ask; 1–3 stars go to private feedback first so the
 * studio can fix the issue (the Google link is still theirs to use
 * if they ask — never block it).
 */
export function reviewRoute(rating: number): ReviewRoute {
  const r = Math.round(num(rating, 0));
  if (r >= 4) {
    return {
      route: 'google',
      status: 'received',
      sendGoogleReview: true,
      askReferral: true,
      message:
        'Thank you so much! Please share this on Google — it really helps us. And if anyone you know is planning an event, we would love an introduction.',
    };
  }
  return {
    route: 'private_feedback',
    status: 'private_feedback',
    sendGoogleReview: false,
    askReferral: false,
    message:
      'Thank you for being honest, and sorry we fell short. Please tell us what went wrong — we will personally look into it and make it right.',
  };
}

// ------------------------------------------------------------------
// reactivationEligible
// ------------------------------------------------------------------

export interface ReactivationContact {
  optIn?: boolean | null;
  opt_in?: boolean | null;
  optedIn?: boolean | null;
  optOut?: boolean | null;
  opt_out?: boolean | null;
  optedOut?: boolean | null;
  lastContactAt?: Date | string | null;
  last_contact_at?: Date | string | null;
  lastMessageAt?: Date | string | null;
  lastInteractionAt?: Date | string | null;
}

export interface ReactivationCheck {
  eligible: boolean;
  reason: string;
}

/**
 * Reactivation guardrails: an opt-out always wins; by default only
 * explicitly opted-in contacts qualify (plan3_settings.
 * reactivation_opt_in_only); and the contact must have been quiet
 * for at least `minDaysSinceLast` days (default 30) so active
 * conversations are never "reactivated". No last-contact date on
 * record counts as quiet.
 */
export function reactivationCheck(
  contact: ReactivationContact = {},
  options: {
    now?: Date | string;
    minDaysSinceLast?: number;
    optInOnly?: boolean;
  } = {}
): ReactivationCheck {
  const optedOut = contact.optOut ?? contact.opt_out ?? contact.optedOut;
  if (optedOut) return { eligible: false, reason: 'Contact opted out' };

  const optInOnly = options.optInOnly ?? true;
  const optedIn = contact.optIn ?? contact.opt_in ?? contact.optedIn;
  if (optInOnly && !optedIn) {
    return { eligible: false, reason: 'Contact has not opted in' };
  }

  const lastRaw =
    contact.lastContactAt ??
    contact.last_contact_at ??
    contact.lastMessageAt ??
    contact.lastInteractionAt;
  const last = lastRaw ? new Date(lastRaw) : null;
  if (last && !Number.isNaN(last.getTime())) {
    const now = options.now ? new Date(options.now) : new Date();
    const minDays = options.minDaysSinceLast ?? 30;
    const quietDays = (now.getTime() - last.getTime()) / DAY_MS;
    if (quietDays < minDays) {
      return {
        eligible: false,
        reason: `Contacted ${Math.floor(quietDays)} day(s) ago (< ${minDays})`,
      };
    }
  }
  return { eligible: true, reason: 'Opted in and quiet long enough' };
}

export function reactivationEligible(
  contact: ReactivationContact = {},
  options: {
    now?: Date | string;
    minDaysSinceLast?: number;
    optInOnly?: boolean;
  } = {}
): boolean {
  return reactivationCheck(contact, options).eligible;
}

// ------------------------------------------------------------------
// roiFunnel
// ------------------------------------------------------------------

export interface RoiFunnelCounts {
  leads?: number;
  replied?: number;
  conversations?: number;
  quotesSent?: number;
  quotations?: number;
  quotes?: number;
  quotesAccepted?: number;
  accepted?: number;
  bookings?: number;
  booked?: number;
  revenue?: number;
  adSpend?: number;
  spend?: number;
}

export interface RoiFunnel {
  leads: number;
  replied: number;
  quotesSent: number;
  bookings: number;
  revenue: number;
  adSpend: number;
  /** All rates are fractions 0–1; 0 when the denominator is 0. */
  replyRate: number;
  quoteRate: number; // quotesSent / leads
  acceptRate: number; // bookings / quotesSent
  leadToBookingRate: number; // bookings / leads
  costPerLead: number;
  costPerBooking: number;
  /** Revenue / ad spend (0 when no spend recorded). */
  roas: number;
  revenuePerLead: number;
}

function rate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 10000;
}

export function roiFunnel(counts: RoiFunnelCounts = {}): RoiFunnel {
  const leads = Math.max(0, num(counts.leads));
  const replied = Math.max(0, num(counts.replied ?? counts.conversations));
  const quotesSent = Math.max(
    0,
    num(counts.quotesSent ?? counts.quotations ?? counts.quotes)
  );
  const bookings = Math.max(
    0,
    num(
      counts.bookings ??
        counts.booked ??
        counts.quotesAccepted ??
        counts.accepted
    )
  );
  const revenue = Math.max(0, num(counts.revenue));
  const adSpend = Math.max(0, num(counts.adSpend ?? counts.spend));
  return {
    leads,
    replied,
    quotesSent,
    bookings,
    revenue: round2(revenue),
    adSpend: round2(adSpend),
    replyRate: rate(replied, leads),
    quoteRate: rate(quotesSent, leads),
    acceptRate: rate(bookings, quotesSent),
    leadToBookingRate: rate(bookings, leads),
    costPerLead: leads > 0 ? round2(adSpend / leads) : 0,
    costPerBooking: bookings > 0 ? round2(adSpend / bookings) : 0,
    roas: adSpend > 0 ? Math.round((revenue / adSpend) * 100) / 100 : 0,
    revenuePerLead: leads > 0 ? round2(revenue / leads) : 0,
  };
}

// ------------------------------------------------------------------
// languagePrompt
// ------------------------------------------------------------------

const LANGUAGE_PROMPTS: Record<string, string> = {
  en: 'Reply in clear, simple English. Keep it warm and professional.',
  english: 'Reply in clear, simple English. Keep it warm and professional.',
  hi: 'Reply in Hindi (Devanagari script). Keep it warm and respectful; use simple words and keep prices/dates in digits.',
  hindi:
    'Reply in Hindi (Devanagari script). Keep it warm and respectful; use simple words and keep prices/dates in digits.',
  hinglish:
    'Reply in Hinglish — a natural mix of Hindi (Roman script) and English, like people chat on WhatsApp in India. Keep it warm, short and easy to read; keep prices/dates in digits.',
  mr: 'Reply in Marathi (Devanagari script). Keep it warm and respectful; keep prices/dates in digits.',
  marathi:
    'Reply in Marathi (Devanagari script). Keep it warm and respectful; keep prices/dates in digits.',
  gu: 'Reply in Gujarati. Keep it warm and respectful; keep prices/dates in digits.',
  gujarati:
    'Reply in Gujarati. Keep it warm and respectful; keep prices/dates in digits.',
  pa: 'Reply in Punjabi (Gurmukhi script). Keep it warm and friendly; keep prices/dates in digits.',
  punjabi:
    'Reply in Punjabi (Gurmukhi script). Keep it warm and friendly; keep prices/dates in digits.',
  bn: 'Reply in Bengali. Keep it warm and respectful; keep prices/dates in digits.',
  bengali:
    'Reply in Bengali. Keep it warm and respectful; keep prices/dates in digits.',
  ta: 'Reply in Tamil. Keep it warm and respectful; keep prices/dates in digits.',
  tamil:
    'Reply in Tamil. Keep it warm and respectful; keep prices/dates in digits.',
  te: 'Reply in Telugu. Keep it warm and respectful; keep prices/dates in digits.',
  telugu:
    'Reply in Telugu. Keep it warm and respectful; keep prices/dates in digits.',
  kn: 'Reply in Kannada. Keep it warm and respectful; keep prices/dates in digits.',
  kannada:
    'Reply in Kannada. Keep it warm and respectful; keep prices/dates in digits.',
  ml: 'Reply in Malayalam. Keep it warm and respectful; keep prices/dates in digits.',
  malayalam:
    'Reply in Malayalam. Keep it warm and respectful; keep prices/dates in digits.',
  ur: 'Reply in Urdu. Keep it warm and respectful; keep prices/dates in digits.',
  urdu: 'Reply in Urdu. Keep it warm and respectful; keep prices/dates in digits.',
  fr: 'Reply in French. Keep it warm and professional (vouvoiement); keep prices/dates in digits.',
  french:
    'Reply in French. Keep it warm and professional (vouvoiement); keep prices/dates in digits.',
};

/**
 * System-prompt fragment telling the AI which language to reply in.
 * Accepts ISO codes ('hi'), names ('Hindi') and 'hinglish';
 * regional variants like 'hi-IN' resolve to their base language.
 * Unknown languages fall back to naming the language explicitly.
 */
export function languagePrompt(lang?: string | null): string {
  const raw = (lang ?? '').trim().toLowerCase();
  if (!raw) return LANGUAGE_PROMPTS.en;
  if (LANGUAGE_PROMPTS[raw]) return LANGUAGE_PROMPTS[raw];
  const base = raw.split(/[-_]/)[0];
  if (LANGUAGE_PROMPTS[base]) return LANGUAGE_PROMPTS[base];
  return `Reply in ${lang}. Keep it warm and professional; keep prices/dates in digits.`;
}
