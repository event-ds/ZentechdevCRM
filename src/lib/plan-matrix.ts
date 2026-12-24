/**
 * Plan gating matrix — the renderable Plan 1 / 2 / 3 feature table.
 *
 * This is the display companion to `plan-gate.ts`:
 *  - `FEATURE_MIN_PLAN` in plan-gate.ts stays the enforcement source
 *    of truth for the features it knows about. Rows for those
 *    features derive `minPlan` from it, so the matrix can never
 *    drift from the gate.
 *  - A few matrix rows (contacts, notifications, qualification,
 *    followupLite, …) are not in `FEATURE_MIN_PLAN` yet. Their
 *    `minPlan` is declared here and locked by plan-matrix.test.ts;
 *    promote a key into `FEATURE_MIN_PLAN` (same tier) before
 *    enforcing it with `canAccess` / `assertPlan`. Until then use
 *    `isFeatureIncluded` for those rows. In particular
 *    `followupLite` is Plan 2 and `followupAutopilot` is Plan 3.
 *
 * Tier rules (see docs/plan-gating-matrix.md):
 *  - Accounts default to Plan 1 (`DEFAULT_PLAN_TIER`).
 *  - Only ZenTechDev (ZenDev) sets an account's tier — clients
 *    cannot change `accounts.plan_tier` themselves.
 *  - Upgrade prompts name the required plan and never show pricing.
 *
 * The ZenDev page renders `PLAN_MATRIX` directly: one row per
 * feature, `plan1` / `plan2` / `plan3` say whether that tier
 * includes it. Group rows by `category` for section headers.
 */

import {
  FEATURE_MIN_PLAN,
  PLAN_TIER_LABELS,
  normalizePlanTier,
  type PlanFeature,
  type PlanTier,
} from './plan-gate';

export type { PlanTier };

/** New accounts start here; ZenDev raises the tier when a plan is sold. */
export const DEFAULT_PLAN_TIER: PlanTier = 1;

/**
 * Features that appear in the matrix but are not (yet) keys of
 * `FEATURE_MIN_PLAN`. Keep tiers here in sync with
 * docs/plan-gating-matrix.md; tests lock the exact values.
 */
export type MatrixOnlyFeature =
  | 'commentToDm'
  | 'instantReply'
  | 'contacts'
  | 'notifications'
  | 'qualification'
  | 'followupLite'
  | 'pipelines'
  | 'broadcasts';

export type PlanMatrixFeature = PlanFeature | MatrixOnlyFeature;

export type PlanMatrixCategory = 'capture' | 'booking' | 'studio';

export const PLAN_MATRIX_CATEGORY_LABELS: Record<PlanMatrixCategory, string> = {
  capture: 'Lead capture',
  booking: 'Booking & follow-up',
  studio: 'Studio OS',
};

export interface PlanMatrixRow {
  feature: PlanMatrixFeature;
  label: string;
  category: PlanMatrixCategory;
  /** Lowest tier that includes this feature. */
  minPlan: PlanTier;
  /** Included on Plan 1 / 2 / 3 respectively (tier >= minPlan). */
  plan1: boolean;
  plan2: boolean;
  plan3: boolean;
  /** One-line scope note, safe to show next to the row. No pricing. */
  description: string;
}

export interface PlanTierSummary {
  tier: PlanTier;
  label: string;
  tagline: string;
  description: string;
}

/** Column headers / tier blurbs for the ZenDev matrix. No pricing. */
export const PLAN_TIER_SUMMARIES: readonly PlanTierSummary[] = [
  {
    tier: 1,
    label: PLAN_TIER_LABELS[1],
    tagline: 'Basic capture',
    description:
      'Website plus WhatsApp/Instagram inbox, comment-to-DM and instant ' +
      'replies. No booking, no follow-up sequences beyond the welcome ' +
      'reply, no ads or studio tools.',
  },
  {
    tier: 2,
    label: PLAN_TIER_LABELS[2],
    tagline: 'Booking & follow-up',
    description:
      'Everything in Plan 1, plus AI qualification questions, Google ' +
      'Calendar booking with reminders, follow-up lite, pipelines/deals ' +
      'and basic broadcasts.',
  },
  {
    tier: 3,
    label: PLAN_TIER_LABELS[3],
    tagline: 'Full studio suite',
    description:
      'Everything in Plan 2, plus Meta Ads ROI, quotations, payments, ' +
      'date holds, full follow-up autopilot and the rest of Studio OS.',
  },
];

function row(
  feature: PlanMatrixFeature,
  label: string,
  category: PlanMatrixCategory,
  minPlan: PlanTier,
  description: string
): PlanMatrixRow {
  return {
    feature,
    label,
    category,
    minPlan,
    plan1: minPlan <= 1,
    plan2: minPlan <= 2,
    plan3: minPlan <= 3,
    description,
  };
}

/**
 * The matrix, in display order (capture → booking → studio).
 * Rows for gate features pass `FEATURE_MIN_PLAN.<feature>` so the
 * matrix follows the gate by construction; matrix-only rows pass
 * their declared tier literally.
 */
export const PLAN_MATRIX: readonly PlanMatrixRow[] = [
  // --- Plan 1: basic capture only -----------------------------------
  row(
    'website',
    'Website',
    'capture',
    FEATURE_MIN_PLAN.website,
    'Mobile-first website that captures leads into the CRM.'
  ),
  row(
    'whatsapp',
    'WhatsApp inbox & automation',
    'capture',
    FEATURE_MIN_PLAN.whatsapp,
    'WhatsApp conversations in one inbox, with automation.'
  ),
  row(
    'instagram',
    'Instagram inbox & automation',
    'capture',
    FEATURE_MIN_PLAN.instagram,
    'Instagram DMs in one inbox, with automation.'
  ),
  row(
    'commentToDm',
    'Comment-to-DM',
    'capture',
    1,
    'A comment on a post or reel automatically opens a DM.'
  ),
  row(
    'instantReply',
    'Instant reply',
    'capture',
    1,
    'Immediate welcome reply to a new lead. Plan 1 has no follow-up ' +
      'sequences beyond this welcome reply.'
  ),
  row(
    'contacts',
    'Contacts',
    'capture',
    1,
    'Lead/contact records captured from website, WhatsApp and Instagram.'
  ),
  row(
    'notifications',
    'Notifications',
    'capture',
    1,
    'Basic new-lead and new-message notifications.'
  ),

  // --- Plan 2: booking & follow-up ----------------------------------
  row(
    'qualification',
    'AI qualification questions',
    'booking',
    2,
    'AI asks qualifying questions (event date, budget, location, name) ' +
      'before booking.'
  ),
  row(
    'booking',
    'Booking',
    'booking',
    FEATURE_MIN_PLAN.booking,
    'Call/meeting booking flow for qualified leads.'
  ),
  row(
    'calendar',
    'Google Calendar booking & reminders',
    'booking',
    FEATURE_MIN_PLAN.calendar,
    'Bookings land on Google Calendar, with reminders.'
  ),
  row(
    'followupLite',
    'Follow-up lite',
    'booking',
    2,
    'Short follow-up sequence only: welcome, reminder and no-show.'
  ),
  row(
    'pipelines',
    'Pipelines & deals',
    'booking',
    2,
    'Pipeline stages and deal tracking for booked leads.'
  ),
  row(
    'broadcasts',
    'Broadcasts (basic)',
    'booking',
    2,
    'Basic broadcast messages to contact lists.'
  ),

  // --- Plan 3: full studio suite ------------------------------------
  row(
    'studio',
    'Studio OS',
    'studio',
    FEATURE_MIN_PLAN.studio,
    'The full studio suite below.'
  ),
  row(
    'ads',
    'Meta Ads',
    'studio',
    FEATURE_MIN_PLAN.ads,
    'Meta Ads connection and lead tracking.'
  ),
  row(
    'roi',
    'Meta Ads ROI reports',
    'studio',
    FEATURE_MIN_PLAN.roi,
    'Ad spend versus leads/bookings ROI reporting.'
  ),
  row(
    'quotation',
    'Quotations & accept',
    'studio',
    FEATURE_MIN_PLAN.quotation,
    'Customised quotation the client can accept.'
  ),
  row(
    'payments',
    'Payments & ledger',
    'studio',
    FEATURE_MIN_PLAN.payments,
    'Payment tracking and ledger for accepted quotations.'
  ),
  row(
    'dateHold',
    'Date holds',
    'studio',
    FEATURE_MIN_PLAN.dateHold,
    'Hold an event date for a lead before it is booked out.'
  ),
  row(
    'followupAutopilot',
    'Follow-up autopilot (full)',
    'studio',
    FEATURE_MIN_PLAN.followupAutopilot,
    'Full automated follow-up sequences, beyond follow-up lite.'
  ),
  row(
    'leadScore',
    'Lead scoring & hot-lead alerts',
    'studio',
    FEATURE_MIN_PLAN.leadScore,
    'Lead score with hot-lead alerts when a lead heats up.'
  ),
  row(
    'missedCall',
    'Missed-call recovery',
    'studio',
    FEATURE_MIN_PLAN.missedCall,
    'Automatic follow-up when a call is missed.'
  ),
  row(
    'review',
    'Reviews & referrals',
    'studio',
    FEATURE_MIN_PLAN.review,
    'Review requests and referral prompts after an event.'
  ),
  row(
    'eventOps',
    'Event operations',
    'studio',
    FEATURE_MIN_PLAN.eventOps,
    'Day-of-event operations tracking.'
  ),
  row(
    'reactivation',
    'Reactivation segments',
    'studio',
    FEATURE_MIN_PLAN.reactivation,
    'Segment old leads and reactivate them with targeted campaigns.'
  ),
  row(
    'portal',
    'Client portal',
    'studio',
    FEATURE_MIN_PLAN.portal,
    'Portal where the end client sees their booking and documents.'
  ),
  row(
    'multiLanguage',
    'Multi-language & voice',
    'studio',
    FEATURE_MIN_PLAN.multiLanguage,
    'Multi-language replies and voice handling.'
  ),
];

const ROW_BY_FEATURE: ReadonlyMap<PlanMatrixFeature, PlanMatrixRow> = new Map(
  PLAN_MATRIX.map((r) => [r.feature, r])
);

/** The matrix row for `feature`. Every PlanMatrixFeature has one. */
export function planMatrixRow(feature: PlanMatrixFeature): PlanMatrixRow {
  const found = ROW_BY_FEATURE.get(feature);
  if (!found) {
    // Unreachable for typed callers; guards untyped/JS callers.
    throw new Error(`Unknown plan matrix feature: ${String(feature)}`);
  }
  return found;
}

/**
 * True iff an account on `tier` includes `feature` per the matrix.
 * Missing/invalid tiers fail closed to Plan 1, matching plan-gate.
 * For gate features this agrees with `canAccess` by construction.
 */
export function isFeatureIncluded(
  feature: PlanMatrixFeature,
  tier: PlanTier | number | null | undefined
): boolean {
  return normalizePlanTier(tier) >= planMatrixRow(feature).minPlan;
}

/** All rows included on `tier`, in display order. */
export function featuresForPlan(
  tier: PlanTier | number | null | undefined
): PlanMatrixRow[] {
  const normalized = normalizePlanTier(tier);
  return PLAN_MATRIX.filter((r) => normalized >= r.minPlan);
}

/** Rows that first unlock at `tier` — what upgrading to it adds. */
export function featuresUnlockedAt(tier: PlanTier): PlanMatrixRow[] {
  return PLAN_MATRIX.filter((r) => r.minPlan === tier);
}

/**
 * Upgrade prompt for a locked feature, or null when `tier` already
 * includes it. Names the required plan only — never pricing;
 * upgrades are arranged with ZenTechDev (ZenDev sets the tier).
 */
export function upgradePromptFor(
  feature: PlanMatrixFeature,
  tier: PlanTier | number | null | undefined
): string | null {
  const { label, minPlan } = planMatrixRow(feature);
  if (isFeatureIncluded(feature, tier)) return null;
  return (
    `${label} is part of ${PLAN_TIER_LABELS[minPlan]}. ` +
    'Talk to ZenTechDev to upgrade.'
  );
}
