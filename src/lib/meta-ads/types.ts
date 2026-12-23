/** Meta Ads leads dashboard types.
 * Live rows come from the Meta Marketing API (ads_read only) via
 * src/lib/meta-ads/server.ts. `qualified`/`booked` are null for live
 * rows: Meta cannot attribute CRM pipeline outcomes to a campaign
 * without a ref/UTM join, so the UI shows CRM counts separately
 * instead of inventing attribution. Demo rows keep sample numbers. */
export interface CampaignRow {
  id: string;
  name: string;
  status: "active" | "paused" | "other";
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
  qualified: number | null;
  booked: number | null;
}

export interface AdAccountOption {
  /** Graph id, e.g. "act_1234567890". */
  id: string;
  name: string;
  currency: string;
  accountStatus: number;
}

export const demoCampaigns: CampaignRow[] = [
  { id: "demo-1", name: "Wedding Dates — WhatsApp (Demo)", status: "active", spend: 12400, impressions: 84200, clicks: 2130, leads: 86, qualified: 41, booked: 12 },
  { id: "demo-2", name: "Clinic Appointments — Lead Form (Demo)", status: "active", spend: 7800, impressions: 41900, clicks: 1120, leads: 54, qualified: 29, booked: 9 },
  { id: "demo-3", name: "Salon Offer — Instagram DM (Demo)", status: "paused", spend: 3600, impressions: 22100, clicks: 640, leads: 21, qualified: 8, booked: 2 },
];

export const cpl = (r: CampaignRow) => (r.leads ? r.spend / r.leads : 0);
