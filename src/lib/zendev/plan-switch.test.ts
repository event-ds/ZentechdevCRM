import { afterEach, describe, expect, it } from 'vitest';
import {
  isOwnerMobile,
  isPlanSwitchConfigured,
  normalizeMobile,
  verifyPlanSwitchCredentials,
} from './plan-switch';

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

const TEST_PASSWORD = 'owner-only-test-password';

afterEach(() => {
  delete process.env.PLAN_SWITCH_PASSWORD_SHA256;
});

describe('plan-switch gate', () => {
  it('accepts only the owner mobile, with optional +91', () => {
    expect(isOwnerMobile('7725057874')).toBe(true);
    expect(isOwnerMobile('+91 77250 57874')).toBe(true);
    expect(isOwnerMobile('917725057874')).toBe(true);
    expect(isOwnerMobile('7424354909')).toBe(false);
    expect(isOwnerMobile('772505787')).toBe(false);
    expect(isOwnerMobile('')).toBe(false);
    expect(isOwnerMobile(undefined)).toBe(false);
    expect(normalizeMobile('+91-77250-57874')).toBe('7725057874');
  });

  it('is configured via committed fallback digest; wrong password fails', async () => {
    expect(isPlanSwitchConfigured()).toBe(true);
    expect(
      await verifyPlanSwitchCredentials('7725057874', TEST_PASSWORD),
    ).toBe(false);
  });

  it('fails closed on a malformed env digest', async () => {
    process.env.PLAN_SWITCH_PASSWORD_SHA256 = 'not-a-hash';
    expect(isPlanSwitchConfigured()).toBe(false);
    expect(
      await verifyPlanSwitchCredentials('7725057874', TEST_PASSWORD),
    ).toBe(false);
  });

  it('verifies owner mobile + correct password only', async () => {
    process.env.PLAN_SWITCH_PASSWORD_SHA256 = await sha256Hex(TEST_PASSWORD);
    expect(isPlanSwitchConfigured()).toBe(true);
    expect(
      await verifyPlanSwitchCredentials('7725057874', TEST_PASSWORD),
    ).toBe(true);
    expect(
      await verifyPlanSwitchCredentials('+917725057874', TEST_PASSWORD),
    ).toBe(true);
    // Right password, wrong (team member) mobile — rejected.
    expect(
      await verifyPlanSwitchCredentials('9238744103', TEST_PASSWORD),
    ).toBe(false);
    // Owner mobile, wrong password — rejected.
    expect(await verifyPlanSwitchCredentials('7725057874', 'wrong')).toBe(
      false,
    );
    expect(await verifyPlanSwitchCredentials('7725057874', '')).toBe(false);
  });
});
