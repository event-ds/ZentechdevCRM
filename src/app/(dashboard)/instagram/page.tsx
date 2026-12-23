import Link from "next/link";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";

import { getCurrentAccount } from "@/lib/auth/account";
import { hasMinRole } from "@/lib/auth/roles";
import {
  instagramRedirectUri,
  instagramWebhookUrl,
  instagramWebhookVerifyToken,
  loadInstagramPageData,
  loadMessages,
} from "@/lib/instagram/server";
import { isWindowOpen } from "@/lib/instagram/graph";
import { demoConversations, demoRules } from "@/lib/instagram/types";
import {
  InstagramControls,
  InstagramInbox,
  InstagramLog,
  InstagramRules,
} from "./instagram-client";

export const dynamic = "force-dynamic";

const SAND = "#D9C7A3";
const FOREST = "#1F2A1F";
const PINE = "#3E5A3F";
const BRONZE = "#B08D57";

type Tab = "inbox" | "rules" | "log";

export default async function InstagramPage({
  searchParams,
}: {
  searchParams: Promise<{ ig?: string; tab?: string; c?: string }>;
}) {
  const t = await getTranslations("Instagram");
  const tSidebar = await getTranslations("Sidebar");
  const { ig, tab: tabParam, c } = await searchParams;
  const tab: Tab =
    tabParam === "rules" || tabParam === "log" ? tabParam : "inbox";
  const ctx = await getCurrentAccount();
  const headerList = await headers();
  const host =
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const origin = host ? `${proto}://${host}` : "";

  const { connection, issue, conversations, rules, events } =
    await loadInstagramPageData(ctx.accountId);
  const connected = Boolean(connection);
  // Demo preview only where live data cannot exist yet: no connection
  // for the inbox; missing table for rules. Real rules stay editable
  // before connecting (they just don't fire until webhooks are live).
  const inboxDemo = !connected;
  const shownConversations = inboxDemo ? demoConversations : conversations;
  const rulesReadOnly = issue === "table";
  const shownRules = rulesReadOnly ? demoRules : rules;

  const matched = shownConversations.find((conv) => conv.id === c) ?? null;
  const selected = matched ?? shownConversations[0] ?? null;
  // Mobile DM pattern: list first, thread only after an explicit tap
  // (?c=). Desktop keeps auto-selecting the first conversation.
  const explicitSelection = matched !== null;
  const mobileThread = tab === "inbox" && explicitSelection;
  const messages =
    connected && selected ? await loadMessages(ctx.accountId, selected.id) : [];

  const statusMessage =
    ig === "connected"
      ? t("statusConnected")
      : ig === "cancelled"
        ? t("statusCancelled")
        : ig === "error-already-connected"
          ? t("statusAlreadyConnected")
          : ig?.startsWith("error") || ig?.startsWith("setup")
            ? t("statusError")
            : null;

  const tabs: { id: Tab; label: string }[] = [
    { id: "inbox", label: t("tabInbox") },
    { id: "rules", label: t("tabRules") },
    { id: "log", label: t("tabLog") },
  ];

  return (
    <main
      className="mx-auto max-w-6xl min-w-0 p-6 max-md:mx-[-1rem] max-md:-mt-4 max-md:-mb-6 max-md:max-w-none max-md:p-0 sm:max-md:mx-[-1.5rem] sm:max-md:-mt-6"
      style={{ background: "#FFFAF0", color: "#0B0F0D" }}
    >
      <div
        className={`flex flex-wrap items-center gap-3 max-md:px-4 max-md:pt-4 ${mobileThread ? "max-md:hidden" : ""}`}
      >
        <h1 className="text-2xl font-bold" style={{ color: FOREST }}>
          {t("title")}
        </h1>
        <span
          className="rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
          style={{
            borderColor: "rgba(176,141,87,0.5)",
            background: "rgba(176,141,87,0.1)",
            color: "#8a6d3f",
          }}
        >
          {tSidebar("beta")}
        </span>
        <span
          className="max-w-full truncate rounded-full px-3 py-1 text-xs font-semibold text-white"
          style={{ background: connected ? PINE : BRONZE }}
        >
          {connected && connection?.username
            ? t("liveBadge", { username: connection.username })
            : connected
              ? t("connectedAs", { username: connection?.igUserId ?? "" })
              : t("demoBadge")}
        </span>
        <div className="ml-auto max-sm:ml-0 max-sm:w-full">
          <InstagramControls
            connected={connected}
            canManage={hasMinRole(ctx.role, "admin")}
          />
        </div>
      </div>
      <p className={`mt-2 text-sm opacity-70 max-md:px-4 ${tab === "inbox" ? "max-md:hidden" : ""}`}>{t("subtitle")}</p>
      <p className={`mt-1 text-sm opacity-70 max-md:px-4 ${tab === "inbox" ? "max-md:hidden" : ""}`}>
        {connected && connection?.username
          ? t("connectedAs", { username: connection.username })
          : t("notConnected")}
        {connection?.tokenExpiresAt
          ? ` · ${t("tokenExpires", {
              date: new Date(connection.tokenExpiresAt).toLocaleDateString(),
            })}`
          : ""}
        {connection?.lastSyncedAt
          ? ` · ${t("lastSynced", {
              time: new Date(connection.lastSyncedAt).toLocaleString(),
            })}`
          : ""}
      </p>
      {connection?.lastError && (
        <p className="mt-1 text-sm text-red-700 max-md:px-4">
          {t("lastError", { code: connection.lastError })}
        </p>
      )}

      {statusMessage && (
        <p
          className={`mt-4 rounded-2xl border bg-white px-4 py-3 text-sm max-md:mx-4 ${mobileThread ? "max-md:hidden" : ""}`}
          style={{ borderColor: SAND }}
        >
          {statusMessage}
        </p>
      )}

      {!connected && (
        <section
          className={`mt-4 rounded-2xl border bg-white p-4 text-sm max-md:mx-4 sm:p-5 ${mobileThread ? "max-md:hidden" : ""}`}
          style={{ borderColor: SAND }}
        >
          <p className="font-semibold" style={{ color: FOREST }}>
            {t("setupTitle")}
          </p>
          {issue && (
            <p className="mt-1 opacity-80">
              {issue === "env" ? t("setupEnv") : t("setupTable")}
            </p>
          )}
          <p className="mt-3 font-semibold" style={{ color: FOREST }}>
            {t("setupStepsTitle")}
          </p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 opacity-80">
            <li>{t("step1")}</li>
            <li>{t("step2")}</li>
            <li>{t("step3")}</li>
            <li>{t("step4")}</li>
            <li>{t("step5")}</li>
            <li>{t("step6")}</li>
          </ol>
          <dl className="mt-3 space-y-1 font-mono text-xs break-all opacity-80">
            <div>
              <dt className="inline font-semibold">
                {t("redirectUriLabel")}:{" "}
              </dt>
              <dd className="inline">{instagramRedirectUri(origin)}</dd>
            </div>
            <div>
              <dt className="inline font-semibold">{t("webhookUrlLabel")}: </dt>
              <dd className="inline">{instagramWebhookUrl(origin)}</dd>
            </div>
            <div>
              <dt className="inline font-semibold">
                {t("verifyTokenLabel")}:{" "}
              </dt>
              <dd className="inline">
                {instagramWebhookVerifyToken()
                  ? t("verifyTokenSet")
                  : t("verifyTokenMissing")}
              </dd>
            </div>
          </dl>
        </section>
      )}

      <nav
        aria-label={t("title")}
        className={`mt-6 flex gap-2 overflow-x-auto pb-1 max-md:mt-4 max-md:px-4 ${mobileThread ? "max-md:hidden" : ""}`}
      >
        {tabs.map(({ id, label }) => (
          <Link
            key={id}
            href={`/instagram?tab=${id}`}
            aria-current={tab === id ? "page" : undefined}
            className="inline-flex min-h-11 shrink-0 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
            style={
              tab === id
                ? { background: FOREST, borderColor: FOREST, color: "#FFFAF0" }
                : { background: "#FFFFFF", borderColor: SAND, color: FOREST }
            }
          >
            {label}
          </Link>
        ))}
      </nav>

      <div className={`mt-4 ${tab === "inbox" ? (mobileThread ? "max-md:mt-0" : "max-md:mt-3") : "max-md:px-4 max-md:pb-4"}`}>
        {tab === "inbox" && (
          <InstagramInbox
            conversations={shownConversations}
            selected={selected}
            explicitSelection={explicitSelection}
            messages={messages}
            demo={inboxDemo}
            canReply={hasMinRole(ctx.role, "agent")}
            windowOpen={isWindowOpen(selected?.windowExpiresAt ?? null)}
          />
        )}
        {tab === "rules" && (
          <InstagramRules
            rules={shownRules}
            canManage={hasMinRole(ctx.role, "admin")}
            readOnly={rulesReadOnly}
          />
        )}
        {tab === "log" && <InstagramLog events={events} />}
      </div>
    </main>
  );
}
