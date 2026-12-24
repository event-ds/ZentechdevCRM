import { describe, expect, it } from 'vitest'

import {
  FEATURE_LABELS,
  FEATURE_MIN_PLAN,
  PlanGateError,
  assertPlan,
  canAccess,
  isPlanTier,
  normalizePlanTier,
  requiredPlan,
  type PlanFeature,
} from './plan-gate'

describe('FEATURE_MIN_PLAN', () => {
  it('maps Plan 1 features to tier 1', () => {
    expect(FEATURE_MIN_PLAN.website).toBe(1)
    expect(FEATURE_MIN_PLAN.whatsapp).toBe(1)
    expect(FEATURE_MIN_PLAN.instagram).toBe(1)
  })

  it('maps booking/calendar to tier 2', () => {
    expect(FEATURE_MIN_PLAN.booking).toBe(2)
    expect(FEATURE_MIN_PLAN.calendar).toBe(2)
  })

  it('maps every studio-suite feature to tier 3', () => {
    const plan3: PlanFeature[] = [
      'studio',
      'quotation',
      'payments',
      'dateHold',
      'followupAutopilot',
      'leadScore',
      'missedCall',
      'review',
      'eventOps',
      'roi',
      'reactivation',
      'portal',
      'multiLanguage',
      'ads',
    ]
    for (const feature of plan3) {
      expect(FEATURE_MIN_PLAN[feature], feature).toBe(3)
    }
  })

  it('has a label for every feature', () => {
    for (const feature of Object.keys(FEATURE_MIN_PLAN) as PlanFeature[]) {
      expect(FEATURE_LABELS[feature]).toBeTruthy()
    }
  })
})

describe('canAccess', () => {
  it('Plan 1 unlocks only Plan 1 features', () => {
    expect(canAccess(1, 'website')).toBe(true)
    expect(canAccess(1, 'whatsapp')).toBe(true)
    expect(canAccess(1, 'instagram')).toBe(true)
    expect(canAccess(1, 'booking')).toBe(false)
    expect(canAccess(1, 'quotation')).toBe(false)
  })

  it('Plan 2 unlocks booking/calendar but not Plan 3', () => {
    expect(canAccess(2, 'website')).toBe(true)
    expect(canAccess(2, 'booking')).toBe(true)
    expect(canAccess(2, 'calendar')).toBe(true)
    expect(canAccess(2, 'studio')).toBe(false)
    expect(canAccess(2, 'ads')).toBe(false)
  })

  it('Plan 3 unlocks everything', () => {
    for (const feature of Object.keys(FEATURE_MIN_PLAN) as PlanFeature[]) {
      expect(canAccess(3, feature), feature).toBe(true)
    }
  })

  it('treats missing/invalid tiers as Plan 1 (fail closed)', () => {
    expect(canAccess(null, 'website')).toBe(true)
    expect(canAccess(undefined, 'booking')).toBe(false)
    expect(canAccess(0, 'quotation')).toBe(false)
    expect(canAccess(Number.NaN, 'calendar')).toBe(false)
  })
})

describe('normalizePlanTier / isPlanTier', () => {
  it('passes through valid tiers', () => {
    expect(normalizePlanTier(1)).toBe(1)
    expect(normalizePlanTier(2)).toBe(2)
    expect(normalizePlanTier(3)).toBe(3)
  })

  it('falls back to 1 for junk and clamps above 3', () => {
    expect(normalizePlanTier(null)).toBe(1)
    expect(normalizePlanTier(undefined)).toBe(1)
    expect(normalizePlanTier('3')).toBe(1)
    expect(normalizePlanTier(0)).toBe(1)
    expect(normalizePlanTier(-2)).toBe(1)
    expect(normalizePlanTier(99)).toBe(3)
  })

  it('isPlanTier accepts only 1|2|3', () => {
    expect(isPlanTier(1)).toBe(true)
    expect(isPlanTier(2)).toBe(true)
    expect(isPlanTier(3)).toBe(true)
    expect(isPlanTier(0)).toBe(false)
    expect(isPlanTier(4)).toBe(false)
    expect(isPlanTier('2')).toBe(false)
    expect(isPlanTier(null)).toBe(false)
  })
})

describe('assertPlan', () => {
  it('returns the normalized tier when access is allowed', () => {
    expect(assertPlan(2, 'booking')).toBe(2)
    expect(assertPlan(3, 'quotation')).toBe(3)
    expect(assertPlan(null, 'website')).toBe(1)
  })

  it('throws PlanGateError with feature and tiers when locked', () => {
    let caught: unknown
    try {
      assertPlan(1, 'quotation')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(PlanGateError)
    const err = caught as PlanGateError
    expect(err.feature).toBe('quotation')
    expect(err.currentTier).toBe(1)
    expect(err.requiredTier).toBe(3)
    expect(err.status).toBe(403)
    expect(err.message).toContain('Plan 3')
  })

  it('requiredPlan mirrors the map', () => {
    expect(requiredPlan('instagram')).toBe(1)
    expect(requiredPlan('calendar')).toBe(2)
    expect(requiredPlan('portal')).toBe(3)
  })
})
