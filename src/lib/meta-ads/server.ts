import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { decrypt, encrypt } from "@/lib/whatsapp/encryption";
import { GRAPH_BASE, mapAdAccounts, mapInsights } from "./graph";
import type { AdAccountOption, CampaignRow } from "./types";

/**
 * Server-only Meta Marketing API connection.
 *
 * Tokens are stored AES-256-GCM encrypted (existing ENCRYPTION_KEY
 * keyring, src/lib/whatsapp/encryption.ts) in meta_ads_connections
 * (migration 075) and only ever decrypted here. Nothing in this
 * module returns a token or the app secret to a caller, and errors
 * are collapsed to short codes so Graph payloads never leak.
 */

export type MetaSetupIssue = "env" | "table" | null;

export interface MetaConnection {
  adAccountId: string;
  adAccountName: string;
  currency: string;
  availableAccounts: AdAccountOption[];
  tokenExpiresAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

interface ConnectionRow {
  account_id: string;
  ad_account_id: string;
  ad_account_name: string | null;
  currency: string | null;
  available_ad_accounts: AdAccountOption[] | null;
  encrypted_access_token: string;
  token_expires_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
}

export function metaAppCredentials(): { appId: string; appSecret: string } | null {
  const appId = process.env.META_APP_ID?.trim();
  // META_APP_SECRET may be a comma-separated list (multi-WABA setups);
  // the Ads connection uses the first entry that looks like a real
  // app secret (32 hex chars). The CRM's value was previously filled
  // with a WhatsApp access token (EAA…) — treat that as "not
  // configured" instead of failing OAuth with a confusing Graph error.
  const appSecret = (process.env.META_APP_SECRET ?? "")
    .split(",")
    .map((s) => s.trim())
    .find((s) => /^[0-9a-fA-F]{32}$/.test(s));
  if (!appId || !appSecret) return null;
  return { appId, appSecret };
}

export function metaRedirectUri(origin: string): string {
  const base = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || origin).replace(/\/$/, "");
  return `${base}/api/meta-ads/callback`;
}

let _admin: SupabaseClient | null = null;
function admin(): SupabaseClient {
  _admin ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
  return _admin;
}

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /meta_ads_connections/.test(error.message ?? "") &&
      /(does not exist|schema cache|not find)/i.test(error.message ?? "")
  );
}

export async function loadConnection(
  accountId: string,
): Promise<{ connection: MetaConnection | null; issue: MetaSetupIssue }> {
  if (!metaAppCredentials()) return { connection: null, issue: "env" };
  const { data, error } = await admin()
    .from("meta_ads_connections")
    .select(
      "ad_account_id, ad_account_name, currency, available_ad_accounts, token_expires_at, last_synced_at, last_error",
    )
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return { connection: null, issue: "table" };
    console.error("[meta-ads] connection load failed:", error.code ?? "unknown");
    return { connection: null, issue: null };
  }
  if (!data) return { connection: null, issue: null };
  const row = data as Omit<ConnectionRow, "account_id" | "encrypted_access_token">;
  return {
    issue: null,
    connection: {
      adAccountId: row.ad_account_id,
      adAccountName: row.ad_account_name ?? row.ad_account_id,
      currency: row.currency ?? "INR",
      availableAccounts: row.available_ad_accounts ?? [],
      tokenExpiresAt: row.token_expires_at,
      lastSyncedAt: row.last_synced_at,
      lastError: row.last_error,
    },
  };
}

class GraphError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function graphGet(path: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(`${GRAPH_BASE}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json().catch(() => null)) as
    | { error?: { code?: number; type?: string } }
    | null;
  if (!res.ok || body?.error) {
    // Never surface Graph's message: it can echo token fragments.
    throw new GraphError(
      body?.error?.code === 190 ? "token_expired" : `graph_${body?.error?.code ?? res.status}`,
    );
  }
  return body;
}

export async function exchangeCodeForLongLivedToken(
  code: string,
  redirectUri: string,
): Promise<{ token: string; expiresAt: string | null }> {
  const creds = metaAppCredentials();
  if (!creds) throw new GraphError("env_missing");
  const short = (await graphGet("oauth/access_token", {
    client_id: creds.appId,
    client_secret: creds.appSecret,
    redirect_uri: redirectUri,
    code,
  })) as { access_token?: string };
  if (!short.access_token) throw new GraphError("no_token");
  const long = (await graphGet("oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: creds.appId,
    client_secret: creds.appSecret,
    fb_exchange_token: short.access_token,
  })) as { access_token?: string; expires_in?: number };
  const token = long.access_token ?? short.access_token;
  const expiresAt = long.expires_in
    ? new Date(Date.now() + long.expires_in * 1000).toISOString()
    : null;
  return { token, expiresAt };
}

export async function fetchAdAccounts(token: string): Promise<AdAccountOption[]> {
  const body = await graphGet("me/adaccounts", {
    fields: "id,name,currency,account_status",
    limit: "100",
    access_token: token,
  });
  return mapAdAccounts(body);
}

export async function saveConnection(opts: {
  accountId: string;
  userId: string;
  token: string;
  expiresAt: string | null;
  accounts: AdAccountOption[];
}): Promise<{ issue: MetaSetupIssue }> {
  const { data: existing } = await admin()
    .from("meta_ads_connections")
    .select("ad_account_id")
    .eq("account_id", opts.accountId)
    .maybeSingle();
  const keep =
    existing && opts.accounts.some((a) => a.id === existing.ad_account_id)
      ? opts.accounts.find((a) => a.id === existing.ad_account_id)
      : undefined;
  const selected =
    keep ?? opts.accounts.find((a) => a.accountStatus === 1) ?? opts.accounts[0];
  const { error } = await admin()
    .from("meta_ads_connections")
    .upsert(
      {
        account_id: opts.accountId,
        connected_by: opts.userId,
        ad_account_id: selected.id,
        ad_account_name: selected.name,
        currency: selected.currency,
        available_ad_accounts: opts.accounts,
        encrypted_access_token: encrypt(opts.token),
        token_expires_at: opts.expiresAt,
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "account_id" },
    );
  if (error) {
    if (isMissingTable(error)) return { issue: "table" };
    console.error("[meta-ads] connection save failed:", error.code ?? "unknown");
    throw new GraphError("save_failed");
  }
  return { issue: null };
}

export async function selectAdAccount(
  accountId: string,
  adAccountId: string,
): Promise<boolean> {
  const { connection } = await loadConnection(accountId);
  const match = connection?.availableAccounts.find((a) => a.id === adAccountId);
  if (!connection || !match) return false;
  const { error } = await admin()
    .from("meta_ads_connections")
    .update({
      ad_account_id: match.id,
      ad_account_name: match.name,
      currency: match.currency,
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("account_id", accountId);
  return !error;
}

export async function deleteConnection(accountId: string): Promise<boolean> {
  const { error } = await admin()
    .from("meta_ads_connections")
    .delete()
    .eq("account_id", accountId);
  if (error) console.error("[meta-ads] disconnect failed:", error.code ?? "unknown");
  return !error;
}

/** Live campaign rows for the selected ad account, last 30 days.
 * Returns an error code instead of throwing so /ads can degrade to
 * demo data with a clear banner. */
export async function fetchLiveCampaigns(
  accountId: string,
): Promise<{ rows: CampaignRow[] | null; error: string | null }> {
  const { data, error } = await admin()
    .from("meta_ads_connections")
    .select("ad_account_id, encrypted_access_token")
    .eq("account_id", accountId)
    .maybeSingle();
  if (error || !data) return { rows: null, error: "not_connected" };
  try {
    const token = decrypt(data.encrypted_access_token as string);
    const [insights, campaigns] = await Promise.all([
      graphGet(`${data.ad_account_id}/insights`, {
        level: "campaign",
        date_preset: "last_30d",
        fields: "campaign_id,campaign_name,spend,impressions,clicks,actions",
        limit: "100",
        access_token: token,
      }),
      graphGet(`${data.ad_account_id}/campaigns`, {
        fields: "id,effective_status",
        limit: "200",
        access_token: token,
      }),
    ]);
    const statusById = new Map<string, string>();
    for (const c of (campaigns as { data?: { id: string; effective_status?: string }[] }).data ?? []) {
      if (c.effective_status) statusById.set(c.id, c.effective_status);
    }
    const rows = mapInsights(insights, statusById);
    await admin()
      .from("meta_ads_connections")
      .update({ last_synced_at: new Date().toISOString(), last_error: null })
      .eq("account_id", accountId);
    return { rows, error: null };
  } catch (err) {
    const code = err instanceof GraphError ? err.code : "fetch_failed";
    await admin()
      .from("meta_ads_connections")
      .update({ last_error: code })
      .eq("account_id", accountId);
    return { rows: null, error: code };
  }
}
