import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { FEATURE_MIN_PLAN, canAccess, type PlanFeature } from './plan-gate';
import {
  DEFAULT_PLAN_TIER,
  PLAN_MATRIX,
  PLAN_MATRIX_CATEGORY_LABELS,
  PLAN_TIER_SUMMARIES,
  featuresForPlan,
  featuresUnlockedAt,
  isFeatureIncluded,
  planMatrixRow,
  upgradePromptFor,
  type PlanMatrixFeature,
} from './plan-matrix';

/** The agreed matrix, locked: feature -> minimum plan. */
const EXPECTED_MIN_PLAN: Record<PlanMatrixFeature, 1 | 2 | 3> = {
  // Plan 1 — basic capture only
  website: 1,
  whatsapp: 1,
  instagram: 1,
  commentToDm: 1,
  instantReply: 1,
  contacts: 1,
  notifications: 1,
  // Plan 2 — booking & follow-up
  qualification: 2,
  booking: 2,
  calendar: 2,
  followupLite: 2,
  pipelines: 2,
  broadcasts: 2,
  // Plan 3 — full studio suite
  studio: 3,
  ads: 3,
  roi: 3,
  quotation: 3,
  payments: 3,
  dateHold: 3,
  followupAutopilot: 3,
  leadScore: 3,
  missedCall: 3,
  review: 3,
  eventOps: 3,
  reactivation: 3,
  portal: 3,
  multiLanguage: 3,
};

describe('PLAN_MATRIX shape', () => {
  it('has exactly one row per expected feature, no duplicates', () => {
    const features = PLAN_MATRIX.map((r) => r.feature);
    expect(new Set(features).size).toBe(features.length);
    expect([...features].sort()).toEqual(Object.keys(EXPECTED_MIN_PLAN).sort());
  });

  it('locks every feature to its agreed minimum plan', () => {
    for (const row of PLAN_MATRIX) {
      expect(row.minPlan, row.feature).toBe(EXPECTED_MIN_PLAN[row.feature]);
    }
  });

  it('plan1/plan2/plan3 booleans agree with minPlan and are monotonic', () => {
    for (const row of PLAN_MATRIX) {
      expect(row.plan1, row.feature).toBe(row.minPlan <= 1);
      expect(row.plan2, row.feature).toBe(row.minPlan <= 2);
      expect(row.plan3, row.feature).toBe(row.minPlan <= 3);
      // A higher tier never loses a feature a lower tier has.
      if (row.plan1) expect(row.plan2, row.feature).toBe(true);
      if (row.plan2) expect(row.plan3, row.feature).toBe(true);
    }
  });

  it('every row has a label, description and known category', () => {
    for (const row of PLAN_MATRIX) {
      expect(row.label, row.feature).toBeTruthy();
      expect(row.description, row.feature).toBeTruthy();
      expect(
        PLAN_MATRIX_CATEGORY_LABELS[row.category],
        row.feature
      ).toBeTruthy();
    }
  });

  it('rows are grouped capture -> booking -> studio in display order', () => {
    const order = { capture: 0, booking: 1, studio: 2 } as const;
    const seen = PLAN_MATRIX.map((r) => order[r.category]);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });
});

describe('consistency with plan-gate FEATURE_MIN_PLAN', () => {
  it('covers every gate feature with the same minimum plan', () => {
    for (const feature of Object.keys(FEATURE_MIN_PLAN) as PlanFeature[]) {
      expect(planMatrixRow(feature).minPlan, feature).toBe(
        FEATURE_MIN_PLAN[feature]
      );
    }
  });

  it('isFeatureIncluded agrees with canAccess for gate features', () => {
    for (const feature of Object.keys(FEATURE_MIN_PLAN) as PlanFeature[]) {
      for (const tier of [1, 2, 3] as const) {
        expect(isFeatureIncluded(feature, tier), `${feature}@${tier}`).toBe(
          canAccess(tier, feature)
        );
      }
    }
  });

  it('followupLite is Plan 2 and followupAutopilot is Plan 3', () => {
    expect(planMatrixRow('followupLite').minPlan).toBe(2);
    expect(planMatrixRow('followupAutopilot').minPlan).toBe(3);
    expect(FEATURE_MIN_PLAN.followupAutopilot).toBe(3);
  });
});

describe('tier contents', () => {
  it('Plan 1 is basic capture only', () => {
    expect(featuresUnlockedAt(1).map((r) => r.feature)).toEqual([
      'website',
      'whatsapp',
      'instagram',
      'commentToDm',
      'instantReply',
      'contacts',
      'notifications',
    ]);
    // Explicitly excluded from Plan 1:
    for (const feature of [
      'booking',
      'calendar',
      'qualification',
      'followupLite',
      'followupAutopilot',
      'ads',
      'studio',
    ] as PlanMatrixFeature[]) {
      expect(isFeatureIncluded(feature, 1), feature).toBe(false);
    }
  });

  it('Plan 2 adds qualification, calendar booking, follow-up lite, pipelines, broadcasts', () => {
    expect(featuresUnlockedAt(2).map((r) => r.feature)).toEqual([
      'qualification',
      'booking',
      'calendar',
      'followupLite',
      'pipelines',
      'broadcasts',
    ]);
    // Still no studio/ads/autopilot on Plan 2:
    for (const feature of [
      'studio',
      'ads',
      'roi',
      'quotation',
      'followupAutopilot',
    ] as PlanMatrixFeature[]) {
      expect(isFeatureIncluded(feature, 2), feature).toBe(false);
    }
  });

  it('Plan 3 adds the full studio suite', () => {
    expect(featuresUnlockedAt(3).map((r) => r.feature)).toEqual([
      'studio',
      'ads',
      'roi',
      'quotation',
      'payments',
      'dateHold',
      'followupAutopilot',
      'leadScore',
      'missedCall',
      'review',
      'eventOps',
      'reactivation',
      'portal',
      'multiLanguage',
    ]);
  });

  it('featuresForPlan is cumulative: 7 / 13 / 27 rows', () => {
    expect(featuresForPlan(1)).toHaveLength(7);
    expect(featuresForPlan(2)).toHaveLength(13);
    expect(featuresForPlan(3)).toHaveLength(PLAN_MATRIX.length);
    expect(PLAN_MATRIX).toHaveLength(27);
  });

  it('defaults to Plan 1 and fails closed on missing/invalid tiers', () => {
    expect(DEFAULT_PLAN_TIER).toBe(1);
    expect(isFeatureIncluded('website', null)).toBe(true);
    expect(isFeatureIncluded('booking', undefined)).toBe(false);
    expect(isFeatureIncluded('quotation', 0)).toBe(false);
    expect(featuresForPlan(null)).toHaveLength(7);
  });
});

describe('upgrade prompt (no pricing)', () => {
  it('is null when the tier already includes the feature', () => {
    expect(upgradePromptFor('website', 1)).toBeNull();
    expect(upgradePromptFor('booking', 2)).toBeNull();
    expect(upgradePromptFor('quotation', 3)).toBeNull();
  });

  it('names the required plan and ZenTechDev, never a price', () => {
    const prompt = upgradePromptFor('booking', 1);
    expect(prompt).toContain('Plan 2');
    expect(prompt).toContain('ZenTechDev');
    for (const row of PLAN_MATRIX) {
      const text = upgradePromptFor(row.feature, 1) ?? '';
      expect(text, row.feature).not.toMatch(/[₹$€£]|\bprice|\bpricing\b/i);
      expect(row.label, row.feature).not.toMatch(/[₹$€£]/);
      expect(row.description, row.feature).not.toMatch(/[₹$€£]/);
    }
    for (const summary of PLAN_TIER_SUMMARIES) {
      expect(summary.description).not.toMatch(/[₹$€£]|\bprice|\bpricing\b/i);
    }
  });

  it('tier summaries cover Plan 1, 2 and 3 in order', () => {
    expect(PLAN_TIER_SUMMARIES.map((s) => s.tier)).toEqual([1, 2, 3]);
    expect(PLAN_TIER_SUMMARIES.map((s) => s.label)).toEqual([
      'Plan 1',
      'Plan 2',
      'Plan 3',
    ]);
  });
});

describe('docs/plan-gating-matrix.md stays in sync', () => {
  const docs = readFileSync(
    new URL('../../docs/plan-gating-matrix.md', import.meta.url),
    'utf8'
  );

  it('mentions every matrix feature key', () => {
    for (const row of PLAN_MATRIX) {
      expect(docs, row.feature).toContain(`\`${row.feature}\``);
    }
  });

  it('states ZenDev-only tier setting, Plan 1 default and no pricing', () => {
    expect(docs).toMatch(/ZenDev/);
    expect(docs).toMatch(/default.*Plan 1/i);
    expect(docs).toMatch(/no pricing/i);
    expect(docs).not.toMatch(/[₹$€£]/);
  });
});
