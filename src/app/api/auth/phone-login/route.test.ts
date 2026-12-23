import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  users: [] as {
    email: string;
    user_metadata: { phone_number?: string };
  }[],
  passwords: {} as Record<string, string>,
  signInCalls: [] as string[],
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, key: string) => {
    if (key === "service-role-key") {
      return {
        auth: {
          admin: {
            listUsers: async () => ({
              data: { users: h.users },
              error: null,
            }),
          },
        },
      };
    }
    return {
      auth: {
        signInWithPassword: async ({
          email,
          password,
        }: {
          email: string;
          password: string;
        }) => {
          h.signInCalls.push(email);
          if (h.passwords[email] === password) {
            return {
              data: {
                session: {
                  access_token: "access-token",
                  refresh_token: "refresh-token",
                },
              },
              error: null,
            };
          }
          return { data: { session: null }, error: { message: "invalid" } };
        },
      },
    };
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: () => ({ success: true }),
  getClientIp: () => "127.0.0.1",
  rateLimitResponse: () =>
    Response.json({ error: "limited" }, { status: 429 }),
  RATE_LIMITS: {
    phoneLoginIp: { limit: 20, windowMs: 60_000 },
    phoneLoginPhone: { limit: 20, windowMs: 900_000 },
  },
}));

import { POST } from "./route";

function request(body: unknown) {
  return new Request("http://localhost/api/auth/phone-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://dummy.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  h.users = [
    {
      email: "owner@example.com",
      user_metadata: { phone_number: "+919876543210" },
    },
  ];
  h.passwords = { "owner@example.com": "correct-password" };
  h.signInCalls = [];
});

describe("POST /api/auth/phone-login", () => {
  it("returns session tokens for a matching phone + password, never the email", async () => {
    const res = await POST(
      request({ phone: "+91 98765 43210", password: "correct-password" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      access_token: "access-token",
      refresh_token: "refresh-token",
    });
    expect(JSON.stringify(body)).not.toContain("owner@example.com");
  });

  it("gives the same generic 401 for an unknown phone", async () => {
    const res = await POST(
      request({ phone: "+919999999999", password: "correct-password" }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid login credentials" });
    expect(h.signInCalls).toEqual([]);
  });

  it("gives the same generic 401 for a wrong password", async () => {
    const res = await POST(
      request({ phone: "+919876543210", password: "wrong-password" }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid login credentials" });
  });

  it("rejects a phone without country code before any lookup", async () => {
    const res = await POST(
      request({ phone: "9876543210", password: "correct-password" }),
    );
    expect(res.status).toBe(401);
    expect(h.signInCalls).toEqual([]);
  });

  it("logs in when duplicate phones exist but only one password matches", async () => {
    h.users.push({
      email: "other@example.com",
      user_metadata: { phone_number: "+919876543210" },
    });
    h.passwords["other@example.com"] = "different-password";

    const res = await POST(
      request({ phone: "+919876543210", password: "correct-password" }),
    );
    expect(res.status).toBe(200);
  });

  it("refuses when duplicate phones share the same password (ambiguous)", async () => {
    h.users.push({
      email: "other@example.com",
      user_metadata: { phone_number: "+919876543210" },
    });
    h.passwords["other@example.com"] = "correct-password";

    const res = await POST(
      request({ phone: "+919876543210", password: "correct-password" }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid login credentials" });
  });
});
