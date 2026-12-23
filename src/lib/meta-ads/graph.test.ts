import { describe, expect, it } from "vitest";

import {
  buildOAuthUrl,
  extractLeads,
  mapAdAccounts,
  mapInsights,
  statesMatch,
} from "./graph";

describe("buildOAuthUrl", () => {
  it("requests ads_read only, never ads_management", () => {
    const url = new URL(
      buildOAuthUrl({
        appId: "123",
        redirectUri: "https://crm.example.com/api/meta-ads/callback",
        state: "abc",
      }),
    );
    expect(url.searchParams.get("scope")).toBe("ads_read");
    expect(url.searchParams.get("state")).toBe("abc");
    expect(url.searchParams.get("redirect_uri")).toContain("/api/meta-ads/callback");
  });
});

describe("statesMatch", () => {
  it("accepts equal states and rejects mismatches", () => {
    expect(statesMatch("secret-state", "secret-state")).toBe(true);
    expect(statesMatch("secret-state", "secret-statf")).toBe(false);
    expect(statesMatch(undefined, "x")).toBe(false);
    expect(statesMatch("x", null)).toBe(false);
  });
});

describe("mapAdAccounts", () => {
  it("keeps act_ accounts with name/currency/status", () => {
    const accounts = mapAdAccounts({
      data: [
        { id: "act_111", name: "ZenTechDev", currency: "INR", account_status: 1 },
        { id: "999", name: "Not an ad account" },
      ],
    });
    expect(accounts).toEqual([
      { id: "act_111", name: "ZenTechDev", currency: "INR", accountStatus: 1 },
    ]);
  });
});

describe("extractLeads", () => {
  it("takes the largest lead bucket instead of double-counting", () => {
    expect(
      extractLeads([
        { action_type: "lead", value: "12" },
        { action_type: "onsite_conversion.lead_grouped", value: "12" },
        { action_type: "link_click", value: "300" },
      ]),
    ).toBe(12);
    expect(extractLeads(undefined)).toBe(0);
  });
});

describe("mapInsights", () => {
  it("maps spend/clicks/leads and leaves CRM outcomes null", () => {
    const rows = mapInsights(
      {
        data: [
          {
            campaign_id: "c1",
            campaign_name: "Wedding Dates",
            spend: "1500.50",
            impressions: "20000",
            clicks: "450",
            actions: [{ action_type: "lead", value: "9" }],
          },
        ],
      },
      new Map([["c1", "ACTIVE"]]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "c1",
      status: "active",
      spend: 1500.5,
      leads: 9,
      qualified: null,
      booked: null,
    });
  });
});
