import type { ReactNode } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { AlertTriangle, CheckCircle2, CircleHelp } from "lucide-react";

import { getCurrentAccount } from "@/lib/auth/account";
import { hasMinRole } from "@/lib/auth/roles";
import {
  instagramRedirectUri,
  instagramSetupStatus,
  instagramWebhookUrl,
  loadInstagramPageData,
  loadMessages,
} from "@/lib/instagram/server";
import { isWindowOpen } from "@/lib/instagram/graph";
import { demoConversations, demoRules } from "@/lib/instagram/types";
import {
  InstagramControls,
  InstagramCopyButton,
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

type ChecklistStatus = "done" | "missing" | "manual";

function ChecklistRow({
  status,
  statusLabel,
  label,
  detail,
  children,
}: {
  status: ChecklistStatus;
  statusLabel: string;
  label: string;
  detail?: string;
  children?: ReactNode;
}) {
  const pill =
    status === "done"
      ? { background: "rgba(62,90,63,0.12)", color: PINE }
      : status === "missing"
        ? { background: "rgba(176,141,87,0.16)", color: "#8a6d3f" }
        : { background: "rgba(217,199,163,0.35)", color: "#8a6d3f" };
  return (
    <li
      className="flex items-start gap-3 rounded-xl border px-3.5 py-3 sm:px-4"
      style={{
        borderColor: status === "missing" ? "rgba(176,141,87,0.55)" : SAND,
        background: status === "missing" ? "rgba(176,141,87,0.06)" : "#FFFAF0",
      }}
    >
      {status === "done" ? (
        <CheckCircle2
          aria-hidden
          className="mt-0.5 size-5 shrink-0"
          style={{ color: PINE }}
        />
      ) : status === "missing" ? (
        <AlertTriangle
          aria-hidden
          className="mt-0.5 size-5 shrink-0"
          style={{ color: BRONZE }}
        />
      ) : (
        <CircleHelp
          aria-hidden
          className="mt-0.5 size-5 shrink-0"
          style={{ color: "#8a6d3f" }}
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-semibold" style={{ color: FOREST }}>
          {label}
        </p>
        {detail && <p className="mt-0.5 opacity-75">{detail}</p>}
        {children}
      </div>
      <span
        className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase"
        style={pill}
      >
        {statusLabel}
      </span>
    </li>
  );
}

function CopyableValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-2">
      <p className="text-xs font-semibold tracking-wide uppercase opacity-60">
        {label}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <code
          className="min-w-0 flex-1 rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs break-all"
          style={{ borderColor: SAND }}
        >
          {value}
        </code>
        <InstagramCopyButton value={value} />
      </div>
    </div>
  );
}

export default async function InstagramPage({
  searchParams,
}: {
  searchParams: Promise<{ ig?: string; tab?: string; c?: string }>;
}) {
  // Independent of each other — one round-trip instead of five awaits.
  const [t, tSidebar, { ig, tab: tabParam, c }, ctx, headerList] =
    await Promise.all([
      getTranslations("Instagram"),
      getTranslations("Sidebar"),
      searchParams,
      getCurrentAccount(),
      headers(),
    ]);
  const tab: Tab =
    tabParam === "rules" || tabParam === "log" ? tabParam : "inbox";
  const host =
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const origin = host ? `${proto}://${host}` : "";

  // An explicitly selected thread (?c=) is known before the list
  // loads, so fetch its messages in the same round-trip. Scoped by
  // accountId from the session, so an unknown/foreign id returns [].
  // loadMessages never throws on query errors; the catch only guards
  // the not-awaited paths below against unhandled rejections.
  const selectedMessages =
    tab === "inbox" && c
      ? loadMessages(ctx.accountId, c).catch(() => [])
      : null;
  const { connection, issue, conversations, rules, events } =
    await loadInstagramPageData(ctx.accountId, {
      tab,
      selectedConversationId: c ?? null,
    });
  const connected = Boolean(connection);
  const setup = instagramSetupStatus();
  const migrationDone = issue !== "table";
  const envMissing = !setup.appId || !setup.appSecret;
  // Connecting with missing env or a missing ig_accounts table can
  // only fail in the OAuth callback — disable with the reason shown
  // instead of a dead click. A missing verify token does not block
  // connecting (it only gates webhook verification).
  const connectDisabledReason = connected
    ? null
    : envMissing
      ? t("setupEnv")
      : !migrationDone
        ? t("setupTable")
        : null;
  const verifiableDone = [
    migrationDone,
    setup.appId,
    setup.appSecret,
    setup.verifyToken,
  ].filter(Boolean).length;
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
  // Messages only render on the inbox tab; rules/log skip the query.
  const messages =
    tab !== "inbox" || !connected || !selected
      ? []
      : selectedMessages && selected.id === c
        ? await selectedMessages
        : await loadMessages(ctx.accountId, selected.id);

  const statusMessage =
    ig === "connected"
      ? t("statusConnected")
      : ig === "connected-subscribe-failed"
        ? t("statusSubscribeFailed")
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
    <div
      className="mx-auto max-w-6xl min-w-0 max-md:mx-[-1rem] max-md:-mt-4 max-md:-mb-6 max-md:max-w-none max-md:p-0 sm:max-md:mx-[-1.5rem] sm:max-md:-mt-6"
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
          title={connected ? undefined : t("demoBadge")}
        >
          {connected && connection?.username
            ? t("liveBadge", { username: connection.username })
            : connected
              ? t("connectedAs", { username: connection?.igUserId ?? "" })
              : `${t("demoData")} · ${t("notConnected")}`}
        </span>
        <div className="ml-auto max-sm:ml-0 max-sm:w-full">
          <InstagramControls
            connected={connected}
            canManage={hasMinRole(ctx.role, "admin")}
            disabledReason={connectDisabledReason}
          />
        </div>
      </div>
      {/* Subtitle/status stay visible on mobile list views; only the
          open-thread view hides them to give the thread full height. */}
      <p
        className={`mt-2 text-sm opacity-70 max-md:px-4 ${mobileThread ? "max-md:hidden" : ""}`}
      >
        {t("subtitle")}
      </p>
      <p
        className={`mt-1 text-sm opacity-70 max-md:px-4 ${mobileThread ? "max-md:hidden" : ""}`}
      >
        {connected
          ? t("connectedAs", {
              username: connection?.username ?? connection?.igUserId ?? "",
            })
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
        <p
          className={`mt-1 text-sm text-red-700 max-md:px-4 ${mobileThread ? "max-md:hidden" : ""}`}
        >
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
          aria-label={t("checklistTitle")}
          className={`mt-4 overflow-hidden rounded-3xl border bg-white text-sm shadow-[0_18px_45px_-24px_rgba(31,42,31,0.35)] max-md:mx-4 ${mobileThread ? "max-md:hidden" : ""}`}
          style={{ borderColor: SAND }}
        >
          <div
            className="flex items-center gap-3.5 border-b px-4 py-4 sm:px-5"
            style={{
              borderColor: SAND,
              background:
                "linear-gradient(120deg, rgba(240,148,51,0.10), rgba(220,39,67,0.08) 45%, rgba(188,24,136,0.10))",
            }}
          >
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-2xl text-white shadow-[0_10px_24px_-10px_rgba(220,39,67,0.8)]"
              style={{
                background:
                  "linear-gradient(45deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%)",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="size-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
                <circle cx="12" cy="12" r="4.25" />
                <circle cx="17.4" cy="6.6" r="0.6" fill="currentColor" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold tracking-[0.18em] uppercase opacity-60">
                {t("setupStepsTitle")}
              </p>
              <h2
                className="text-base font-bold sm:text-lg"
                style={{ color: FOREST }}
              >
                {t("checklistTitle")}
              </h2>
              <p className="opacity-75">{t("setupTitle")}</p>
            </div>
            <span
              className="shrink-0 rounded-full px-3 py-1 text-xs font-bold text-white"
              style={{ background: verifiableDone === 4 ? PINE : BRONZE }}
            >
              {verifiableDone}/4 · {t("statusDone")}
            </span>
          </div>

          <div className="px-4 py-4 sm:px-5">
            {issue && (
              <p
                className="mb-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 font-medium"
                style={{
                  borderColor: "rgba(176,141,87,0.55)",
                  background: "rgba(176,141,87,0.10)",
                  color: "#6f5527",
                }}
              >
                <AlertTriangle
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0"
                  style={{ color: BRONZE }}
                />
                <span>{issue === "env" ? t("setupEnv") : t("setupTable")}</span>
              </p>
            )}
            <ul className="space-y-2.5">
              <ChecklistRow
                status={migrationDone ? "done" : "missing"}
                statusLabel={t(migrationDone ? "statusDone" : "statusMissing")}
                label={t("checkMigration")}
              >
                <code className="mt-1 block font-mono text-xs break-all opacity-70">
                  supabase/migrations/076_instagram_channel.sql
                </code>
              </ChecklistRow>
              <ChecklistRow
                status={setup.appId ? "done" : "missing"}
                statusLabel={t(setup.appId ? "statusDone" : "statusMissing")}
                label={t("checkAppId")}
                detail="META_APP_ID · META_INSTAGRAM_CONFIG_ID"
              />
              <ChecklistRow
                status={setup.appSecret ? "done" : "missing"}
                statusLabel={t(
                  setup.appSecret ? "statusDone" : "statusMissing"
                )}
                label={t("checkAppSecret")}
                detail="META_APP_SECRET"
              />
              <ChecklistRow
                status={setup.verifyToken ? "done" : "missing"}
                statusLabel={t(
                  setup.verifyToken ? "statusDone" : "statusMissing"
                )}
                label={t("checkVerifyToken")}
                detail={`${t("verifyTokenLabel")}: ${
                  setup.verifyToken
                    ? t("verifyTokenSet")
                    : t("verifyTokenMissing")
                }`}
              />
              <ChecklistRow
                status="manual"
                statusLabel={t("statusManual")}
                label={t("checkMetaApp")}
                detail={t("step1")}
              >
                <CopyableValue
                  label={`${t("redirectUriLabel")} — ${t("step2")}`}
                  value={instagramRedirectUri(origin)}
                />
                <CopyableValue
                  label={`${t("webhookUrlLabel")} — ${t("step3")}`}
                  value={instagramWebhookUrl(origin)}
                />
              </ChecklistRow>
              <ChecklistRow
                status="manual"
                statusLabel={t("statusManual")}
                label={t("checkAllowMessages")}
                detail={t("step4")}
              />
              <ChecklistRow
                status={connectDisabledReason ? "missing" : "manual"}
                statusLabel={t(
                  connectDisabledReason ? "statusMissing" : "statusManual"
                )}
                label={t("checkConnect")}
                detail={t("step5")}
              />
            </ul>
            <p className="mt-3 text-xs opacity-65">{t("step6")}</p>
          </div>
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
    </div>
  );
}
