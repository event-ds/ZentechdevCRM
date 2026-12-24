import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";

import { getCurrentAccount } from "@/lib/auth/account";
import { hasMinRole } from "@/lib/auth/roles";
import {
  fetchLiveCampaigns,
  loadConnection,
  metaRedirectUri,
} from "@/lib/meta-ads/server";
import { cpl, demoCampaigns, type CampaignRow } from "@/lib/meta-ads/types";
import { MetaAdsControls } from "./meta-ads-controls";

export const dynamic = "force-dynamic";

const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
  }
};

export default async function AdsPage({
  searchParams,
}: {
  searchParams: Promise<{ meta?: string }>;
}) {
  const t = await getTranslations("AdsPage");
  const { meta } = await searchParams;
  const ctx = await getCurrentAccount();
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const origin = host ? `${proto}://${host}` : "";

  const { connection, issue } = await loadConnection(ctx.accountId);
  let rows: CampaignRow[] = demoCampaigns;
  let live = false;
  let liveError: string | null = null;
  if (connection && !issue) {
    const result = await fetchLiveCampaigns(ctx.accountId);
    if (result.rows) {
      rows = result.rows;
      live = true;
    } else {
      liveError = result.error;
    }
  }
  const currency = live && connection ? connection.currency : "INR";

  // CRM outcomes are shown separately: Meta cannot attribute them to
  // a campaign without a ref/UTM join, so we never invent that link.
  const [contactsRes, wonRes] = await Promise.all([
    ctx.supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("account_id", ctx.accountId),
    ctx.supabase
      .from("deals")
      .select("id", { count: "exact", head: true })
      .eq("account_id", ctx.accountId)
      .eq("status", "won"),
  ]);
  const crmContacts = contactsRes.count ?? 0;
  const crmWon = wonRes.count ?? 0;

  const totals = rows.reduce(
    (a, r) => ({
      spend: a.spend + r.spend,
      leads: a.leads + r.leads,
      qualified: a.qualified + (r.qualified ?? 0),
      booked: a.booked + (r.booked ?? 0),
    }),
    { spend: 0, leads: 0, qualified: 0, booked: 0 },
  );
  const cards: [string, string][] = [
    [t("adSpend"), money(totals.spend, currency)],
    [t("leads"), String(totals.leads)],
    [t("qualified"), live ? "—" : String(totals.qualified)],
    [t("booked"), live ? "—" : String(totals.booked)],
    [t("costPerLead"), money(totals.leads ? totals.spend / totals.leads : 0, currency)],
    [
      t("costPerBooking"),
      live ? "—" : money(totals.booked ? totals.spend / totals.booked : 0, currency),
    ],
  ];

  const statusMessage =
    meta === "connected"
      ? t("statusConnected")
      : meta === "cancelled"
        ? t("statusCancelled")
        : meta?.startsWith("error")
          ? t("statusError")
          : null;

  return (
    <div
      className="mx-auto min-w-0 max-w-6xl max-md:-mx-4 max-md:-mt-4 max-md:-mb-6 max-md:px-4 max-md:pt-4 max-md:pb-6 sm:max-md:-mx-6 sm:max-md:-mt-6 sm:max-md:px-6"
      style={{ background: "#FFFAF0", color: "#0B0F0D" }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold max-md:text-[26px]" style={{ color: "#1F2A1F" }}>
          {t("title")}
        </h1>
        <span
          className="max-w-full truncate rounded-full px-3 py-1 text-xs font-semibold text-white"
          style={{ background: live ? "#3E5A3F" : "#B08D57" }}
        >
          {live && connection
            ? t("liveBadge", { account: connection.adAccountName })
            : t("demoBadge")}
        </span>
        <div className="ml-auto max-sm:ml-0 max-sm:w-full">
          <MetaAdsControls
            connected={Boolean(connection)}
            setupIssue={issue}
            accounts={connection?.availableAccounts ?? []}
            selectedId={connection?.adAccountId ?? null}
            canManage={hasMinRole(ctx.role, "admin")}
          />
        </div>
      </div>
      <p className="mt-2 text-sm opacity-70">{t("subtitle")}</p>

      {statusMessage && (
        <p
          className="mt-4 rounded-2xl border bg-white px-4 py-3 text-sm"
          style={{ borderColor: "#D9C7A3" }}
        >
          {statusMessage}
        </p>
      )}

      {issue && (
        <section
          className="mt-4 rounded-2xl border bg-white p-4 text-sm"
          style={{ borderColor: "#D9C7A3" }}
        >
          <p className="font-semibold">{t("setupTitle")}</p>
          <p className="mt-1 opacity-80">
            {issue === "env" ? t("setupEnv") : t("setupTable")}
          </p>
          <p className="mt-2 break-all font-mono text-xs opacity-70">
            {t("redirectUriLabel")}: {metaRedirectUri(origin)}
          </p>
        </section>
      )}

      {connection && liveError && (
        <p
          className="mt-4 rounded-2xl border bg-white px-4 py-3 text-sm"
          style={{ borderColor: "#D9C7A3" }}
        >
          {liveError === "token_expired" ? t("tokenExpired") : t("liveError")}
        </p>
      )}

      {connection?.lastSyncedAt && (
        <p className="mt-3 text-xs opacity-60">
          {t("lastSynced", {
            time: new Date(connection.lastSyncedAt).toLocaleString("en-IN"),
          })}
        </p>
      )}

      <section className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
        {cards.map(([k, v]) => (
          <div
            key={k}
            className="min-w-0 rounded-2xl border bg-white p-3.5 sm:p-4"
            style={{ borderColor: "#D9C7A3" }}
          >
            <p
              className="text-xs uppercase tracking-wide"
              style={{ color: "#3E5A3F" }}
            >
              {k}
            </p>
            <p className="mt-1 text-xl font-bold break-words sm:text-2xl">{v}</p>
          </div>
        ))}
      </section>

      {/* Mobile: campaign cards instead of the table. */}
      <section className="mt-6 space-y-2.5 md:hidden">
        {rows.length === 0 ? (
          <p
            className="rounded-2xl border bg-white px-4 py-8 text-center text-sm opacity-60"
            style={{ borderColor: "#D9C7A3" }}
          >
            {t("noCampaigns")}
          </p>
        ) : (
          rows.map((r) => (
            <article
              key={r.id}
              className="rounded-2xl border bg-white p-4"
              style={{ borderColor: "#D9C7A3" }}
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 truncate text-sm font-semibold">{r.name}</h2>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize"
                  style={{
                    background: r.status === "active" ? "#3E5A3F1f" : "#B08D5726",
                    color: r.status === "active" ? "#3E5A3F" : "#8a6d3f",
                  }}
                >
                  {t(`status_${r.status}`)}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5">
                {(
                  [
                    [t("spend"), money(r.spend, currency)],
                    [t("leads"), String(r.leads)],
                    [t("cpl"), money(cpl(r), currency)],
                    [t("impressions"), r.impressions.toLocaleString("en-IN")],
                    [t("clicks"), r.clicks.toLocaleString("en-IN")],
                    [t("booked"), r.booked == null ? "—" : String(r.booked)],
                  ] as [string, string][]
                ).map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="truncate text-[11px] uppercase tracking-wide" style={{ color: "#3E5A3F" }}>
                      {k}
                    </dt>
                    <dd className="truncate text-sm font-bold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))
        )}
      </section>

      <section
        className="mt-6 overflow-x-auto overscroll-x-contain rounded-2xl border bg-white max-md:hidden"
        style={{ borderColor: "#D9C7A3" }}
      >
        <table className="w-full min-w-[44rem] text-sm">
          <thead style={{ background: "#1F2A1F", color: "#FFFAF0" }}>
            <tr>
              {[
                t("campaign"),
                t("status"),
                t("spend"),
                t("impressions"),
                t("clicks"),
                t("leads"),
                t("qualified"),
                t("booked"),
                t("cpl"),
              ].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t" style={{ borderColor: "#EDE4D3" }}>
                <td className="max-w-[14rem] truncate px-4 py-3 font-medium">{r.name}</td>
                <td
                  className="px-4 py-3 capitalize"
                  style={{ color: r.status === "active" ? "#3E5A3F" : "#B08D57" }}
                >
                  {t(`status_${r.status}`)}
                </td>
                <td className="px-4 py-3">{money(r.spend, currency)}</td>
                <td className="px-4 py-3">{r.impressions.toLocaleString("en-IN")}</td>
                <td className="px-4 py-3">{r.clicks.toLocaleString("en-IN")}</td>
                <td className="px-4 py-3">{r.leads}</td>
                <td className="px-4 py-3">{r.qualified ?? "—"}</td>
                <td className="px-4 py-3 font-semibold">{r.booked ?? "—"}</td>
                <td className="px-4 py-3">{money(cpl(r), currency)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-6 text-center opacity-60">
                  {t("noCampaigns")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <p className="mt-4 text-xs opacity-60">
        {t("crmCounts", { contacts: crmContacts, won: crmWon })}
      </p>
      <p className="mt-1 text-xs opacity-60">{t("footnote")}</p>
    </div>
  );
}
