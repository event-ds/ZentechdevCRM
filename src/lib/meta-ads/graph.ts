import type { AdAccountOption, CampaignRow } from "./types";

/** Pure helpers for the Meta Marketing API connection. No secrets,
 * no network — unit-tested in graph.test.ts. */

export const GRAPH_VERSION =
  process.env.META_GRAPH_VERSION?.trim() ||
  process.env.META_API_VERSION?.trim() ||
  "v23.0";
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Read-only by design: never request ads_management. */
export const META_ADS_SCOPE = "ads_read";

export function buildOAuthUrl(opts: {
  appId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.appId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    scope: META_ADS_SCOPE,
    response_type: "code",
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params}`;
}

/** Constant-time-ish state comparison (lengths checked first). */
export function statesMatch(expected: string | undefined, actual: string | null): boolean {
  if (!expected || !actual || expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

interface GraphAdAccount {
  id?: string;
  name?: string;
  currency?: string;
  account_status?: number;
}

export function mapAdAccounts(data: unknown): AdAccountOption[] {
  const rows = (data as { data?: GraphAdAccount[] })?.data ?? [];
  return rows
    .filter((r): r is Required<Pick<GraphAdAccount, "id">> & GraphAdAccount =>
      typeof r.id === "string" && r.id.startsWith("act_"),
    )
    .map((r) => ({
      id: r.id,
      name: r.name?.trim() || r.id,
      currency: r.currency?.trim() || "INR",
      accountStatus: typeof r.account_status === "number" ? r.account_status : 0,
    }));
}

/** Action types that count as a lead for this dashboard. Meta reports
 * lead-form leads under several keys depending on placement; take the
 * max single bucket rather than summing, to avoid double-counting the
 * same lead reported under two action types. */
const LEAD_ACTION_TYPES = [
  "lead",
  "onsite_conversion.lead_grouped",
  "offsite_conversion.fb_pixel_lead",
  "leadgen_grouped",
];

export function extractLeads(actions: unknown): number {
  if (!Array.isArray(actions)) return 0;
  let best = 0;
  for (const action of actions as { action_type?: string; value?: string }[]) {
    if (action.action_type && LEAD_ACTION_TYPES.includes(action.action_type)) {
      const value = Number(action.value ?? 0);
      if (Number.isFinite(value)) best = Math.max(best, value);
    }
  }
  return best;
}

interface GraphInsight {
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: unknown;
}

export function mapInsights(
  data: unknown,
  statusByCampaignId: Map<string, string>,
): CampaignRow[] {
  const rows = (data as { data?: GraphInsight[] })?.data ?? [];
  return rows
    .filter((r) => typeof r.campaign_id === "string")
    .map((r) => {
      const rawStatus = statusByCampaignId.get(r.campaign_id as string);
      const status: CampaignRow["status"] =
        rawStatus === "ACTIVE" ? "active" : rawStatus === "PAUSED" ? "paused" : "other";
      return {
        id: r.campaign_id as string,
        name: r.campaign_name?.trim() || (r.campaign_id as string),
        status,
        spend: Number(r.spend ?? 0) || 0,
        impressions: Number(r.impressions ?? 0) || 0,
        clicks: Number(r.clicks ?? 0) || 0,
        leads: extractLeads(r.actions),
        qualified: null,
        booked: null,
      };
    })
    .sort((a, b) => b.spend - a.spend);
}
