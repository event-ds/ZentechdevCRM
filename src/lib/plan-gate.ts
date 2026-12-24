/**
 * Plan gating — single source of truth for which plan tier unlocks
 * which feature.
 *
 * Tiers live on `accounts.plan_tier` (1 | 2 | 3, default 1, set by
 * ZenTechDev only — see supabase/migrations/080_plan_tiers.sql).
 * This module is the app-side mirror: UI hides/locks features with
 * `canAccess`, server code rejects with `assertPlan`, and RLS on
 * the plan3_* tables enforces Plan 3 at the database regardless of
 * what the app does.
 *
 * No pricing lives here or anywhere client-facing — tiers are
 * named, never priced, in product UI.
 */

export type PlanTier = 1 | 2 | 3

export const PLAN_TIERS: readonly PlanTier[] = [1, 2, 3]

export const PLAN_TIER_LABELS: Record<PlanTier, string> = {
  1: 'Plan 1',
  2: 'Plan 2',
  3: 'Plan 3',
}

/**
 * Minimum tier per feature.
 * Plan 1: website + WhatsApp/Instagram automation.
 * Plan 2: + booking / calendar.
 * Plan 3: the full studio suite.
 */
export const FEATURE_MIN_PLAN = {
  website: 1,
  whatsapp: 1,
  instagram: 1,
  booking: 2,
  qualification: 2,
  followupLite: 2,
  calendar: 2,
  studio: 3,
  quotation: 3,
  payments: 3,
  dateHold: 3,
  followupAutopilot: 3,
  leadScore: 3,
  missedCall: 3,
  review: 3,
  eventOps: 3,
  roi: 3,
  reactivation: 3,
  portal: 3,
  multiLanguage: 3,
  ads: 3,
} as const satisfies Record<string, PlanTier>

export type PlanFeature = keyof typeof FEATURE_MIN_PLAN

export const FEATURE_LABELS: Record<PlanFeature, string> = {
  website: 'Website',
  whatsapp: 'WhatsApp automation',
  instagram: 'Instagram automation',
  booking: 'Booking',
  qualification: 'AI qualification',
  followupLite: 'Follow-up (lite)',
  calendar: 'Calendar',
  studio: 'Studio',
  quotation: 'Quotations',
  payments: 'Payments',
  dateHold: 'Date holds',
  followupAutopilot: 'Follow-up autopilot',
  leadScore: 'Lead scoring',
  missedCall: 'Missed-call recovery',
  review: 'Reviews',
  eventOps: 'Event operations',
  roi: 'ROI reports',
  reactivation: 'Reactivation',
  portal: 'Client portal',
  multiLanguage: 'Multi-language',
  ads: 'Ads',
}

/** True iff `value` is exactly 1, 2 or 3. */
export function isPlanTier(value: unknown): value is PlanTier {
  return value === 1 || value === 2 || value === 3
}

/**
 * Coerce an untrusted tier value (DB row, API payload, stale cache)
 * to a PlanTier. Anything missing/invalid falls back to Plan 1 —
 * the lowest tier, so a bad value locks features instead of
 * unlocking them. Values above 3 clamp to 3.
 */
export function normalizePlanTier(value: unknown): PlanTier {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1
  if (value >= 3) return 3
  if (value >= 2) return 2
  return 1
}

/** Minimum tier that unlocks `feature`. */
export function requiredPlan(feature: PlanFeature): PlanTier {
  return FEATURE_MIN_PLAN[feature]
}

/** True iff an account on `tier` may use `feature`. */
export function canAccess(
  tier: PlanTier | number | null | undefined,
  feature: PlanFeature,
): boolean {
  return normalizePlanTier(tier) >= FEATURE_MIN_PLAN[feature]
}

export class PlanGateError extends Error {
  readonly feature: PlanFeature
  readonly currentTier: PlanTier
  readonly requiredTier: PlanTier
  /** HTTP status API routes should answer with. */
  readonly status = 403

  constructor(tier: PlanTier, feature: PlanFeature) {
    const requiredTier = FEATURE_MIN_PLAN[feature]
    super(
      `${FEATURE_LABELS[feature]} requires ${PLAN_TIER_LABELS[requiredTier]} ` +
        `(account is on ${PLAN_TIER_LABELS[tier]})`,
    )
    this.name = 'PlanGateError'
    this.feature = feature
    this.currentTier = tier
    this.requiredTier = requiredTier
  }
}

/**
 * Throw PlanGateError unless `tier` unlocks `feature`.
 * Returns the normalized tier so callers can chain off it.
 */
export function assertPlan(
  tier: PlanTier | number | null | undefined,
  feature: PlanFeature,
): PlanTier {
  const normalized = normalizePlanTier(tier)
  if (!canAccess(normalized, feature)) {
    throw new PlanGateError(normalized, feature)
  }
  return normalized
}
