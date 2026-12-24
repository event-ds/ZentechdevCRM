import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ZENDEV_COOKIE_NAME,
  ZENDEV_SESSION_MAX_AGE_SECONDS,
  createZendevSession,
  isZendevGatedPath,
  verifyZendevPassword,
  verifyZendevSession,
} from "./gate";

const TEST_PASSWORD = "correct horse battery staple (test only)";

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

const savedEnv = { ...process.env };

beforeEach(async () => {
  process.env.ZENDEV_PASSWORD_SHA256 = await sha256Hex(TEST_PASSWORD);
  process.env.ENCRYPTION_KEY = "test-encryption-key";
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe("zendev gate — password", () => {
  it("exposes the session cookie name and 12h max age", () => {
    expect(ZENDEV_COOKIE_NAME).toBe("zendev_session");
    expect(ZENDEV_SESSION_MAX_AGE_SECONDS).toBe(12 * 60 * 60);
  });

  it("accepts the password whose hash is configured", async () => {
    await expect(verifyZendevPassword(TEST_PASSWORD)).resolves.toBe(true);
  });

  it("rejects a wrong password", async () => {
    await expect(verifyZendevPassword("wrong")).resolves.toBe(false);
    await expect(
      verifyZendevPassword(`${TEST_PASSWORD} `),
    ).resolves.toBe(false);
  });

  it("rejects empty / non-string input", async () => {
    await expect(verifyZendevPassword("")).resolves.toBe(false);
    await expect(verifyZendevPassword(undefined)).resolves.toBe(false);
    await expect(verifyZendevPassword(null)).resolves.toBe(false);
    await expect(verifyZendevPassword(1234)).resolves.toBe(false);
  });

  it("fails closed on a malformed configured hash", async () => {
    process.env.ZENDEV_PASSWORD_SHA256 = "not-a-hash";
    await expect(verifyZendevPassword(TEST_PASSWORD)).resolves.toBe(false);
  });
});

describe("zendev gate — session token", () => {
  it("verifies a freshly minted token", async () => {
    const token = await createZendevSession();
    await expect(verifyZendevSession(token)).resolves.toBe(true);
  });

  it("rejects an expired token", async () => {
    const mintedAt = Date.now() - (ZENDEV_SESSION_MAX_AGE_SECONDS + 60) * 1000;
    const token = await createZendevSession(mintedAt);
    await expect(verifyZendevSession(token)).resolves.toBe(false);
  });

  it("rejects a token with a tampered expiry", async () => {
    const token = await createZendevSession();
    const [, sig] = token.split(".");
    const laterExp =
      Math.floor(Date.now() / 1000) + ZENDEV_SESSION_MAX_AGE_SECONDS * 10;
    await expect(verifyZendevSession(`${laterExp}.${sig}`)).resolves.toBe(
      false,
    );
  });

  it("rejects a token with a tampered signature", async () => {
    const token = await createZendevSession();
    const [exp, sig] = token.split(".");
    const flipped = (sig[0] === "0" ? "1" : "0") + sig.slice(1);
    await expect(verifyZendevSession(`${exp}.${flipped}`)).resolves.toBe(
      false,
    );
  });

  it("rejects tokens signed under a different key", async () => {
    const token = await createZendevSession();
    process.env.ENCRYPTION_KEY = "some-other-key";
    await expect(verifyZendevSession(token)).resolves.toBe(false);
  });

  it("rejects malformed tokens", async () => {
    for (const bad of [undefined, null, "", "abc", "123.", ".abc", "x.y"]) {
      await expect(verifyZendevSession(bad)).resolves.toBe(false);
    }
  });
});

describe("zendev gate — gated path matrix", () => {
  it.each([
    ["/automations", "GET"],
    ["/automations/123", "GET"],
    ["/flows", "POST"],
    ["/flows/abc/runs", "GET"],
    ["/agents", "GET"],
    ["/agents/new", "DELETE"],
    ["/zendev/api-keys", "GET"],
  ])("gates page %s %s", (path, method) => {
    expect(isZendevGatedPath(path, method)).toBe(true);
  });

  it.each([
    ["/api/automations", "POST"],
    ["/api/automations/123", "PATCH"],
    ["/api/automations/123", "DELETE"],
    ["/api/automations/123/duplicate", "POST"],
    ["/api/flows", "POST"],
    ["/api/flows/123", "PUT"],
    ["/api/flows/123/activate", "POST"],
    ["/api/ai/config", "POST"],
    ["/api/ai/config", "DELETE"],
    ["/api/ai/knowledge/123", "PATCH"],
    // API-key management gated for every method, incl. GET.
    ["/api/zendev/plan", "GET"],
    ["/api/zendev/plan", "POST"],
    ["/api/account/api-keys", "GET"],
    ["/api/account/api-keys", "POST"],
    ["/api/account/api-keys/123", "DELETE"],
  ])("gates mutating API %s %s", (path, method) => {
    expect(isZendevGatedPath(path, method)).toBe(true);
  });

  it.each([
    // GET APIs stay open for the client inbox/dashboard.
    ["/api/automations", "GET"],
    ["/api/automations/123", "GET"],
    ["/api/flows", "GET"],
    ["/api/flows/templates", "GET"],
    ["/api/ai/config", "GET"],
    ["/api/ai/usage", "GET"],
    // Inbox AI assist stays client-usable.
    ["/api/ai/draft", "POST"],
    ["/api/ai/autoreply", "POST"],
    // Internal routes carry their own auth — never cookie-gate them.
    ["/api/automations/cron", "GET"],
    ["/api/automations/cron", "POST"],
    ["/api/flows/cron", "POST"],
    ["/api/automations/engine", "POST"],
    // Non-gated surfaces.
    ["/dashboard", "GET"],
    ["/inbox", "GET"],
    ["/zendev", "GET"],
    ["/api/zendev/unlock", "POST"],
    ["/api/whatsapp/send", "POST"],
    // Prefix lookalikes are not the gated sections.
    ["/automations-old", "GET"],
    ["/api/flowsmith", "POST"],
  ])("does not gate %s %s", (path, method) => {
    expect(isZendevGatedPath(path, method)).toBe(false);
  });

  it("is case-insensitive about the method", () => {
    expect(isZendevGatedPath("/api/flows", "post")).toBe(true);
    expect(isZendevGatedPath("/api/flows", "get")).toBe(false);
  });
});
