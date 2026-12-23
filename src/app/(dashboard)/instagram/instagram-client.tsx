"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, Search, Send } from "lucide-react";

import type {
  IgCommentEvent,
  IgCommentRule,
  IgConversationSummary,
  IgMessageRow,
} from "@/lib/instagram/types";

const SAND = "#D9C7A3";
const FOREST = "#1F2A1F";
const PINE = "#3E5A3F";
const BRONZE = "#B08D57";

const buttonClass =
  "inline-flex min-h-11 touch-manipulation items-center justify-center rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const inputClass =
  "min-h-11 w-full touch-manipulation rounded-xl border bg-white px-3 py-2 text-base text-[#0B0F0D] sm:text-sm";
const labelClass = "block text-sm font-medium text-[#1F2A1F]";

// ---------------------------------------------------------------
// Connect / disconnect controls (mirrors MetaAdsControls)
// ---------------------------------------------------------------

export function InstagramControls({
  connected,
  canManage,
}: {
  connected: boolean;
  canManage: boolean;
}) {
  const t = useTranslations("Instagram");
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (!canManage) return null;

  const disconnect = async () => {
    if (!window.confirm(t("disconnectConfirm"))) return;
    setBusy(true);
    try {
      await fetch("/api/instagram/disconnect", { method: "POST" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href="/api/instagram/connect"
        className={`${buttonClass} max-sm:flex-1`}
        style={{ background: PINE }}
      >
        {connected ? t("reconnect") : t("connect")}
      </a>
      {connected && (
        <button
          type="button"
          onClick={() => void disconnect()}
          disabled={busy}
          className={`${buttonClass} max-sm:flex-1`}
          style={{ background: BRONZE }}
        >
          {t("disconnect")}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------
// Inbox: conversation list + thread + reply box
// ---------------------------------------------------------------

function ReplyBox({
  conversationId,
  windowOpen,
  canReply,
}: {
  conversationId: string;
  windowOpen: boolean;
  canReply: boolean;
}) {
  const t = useTranslations("Instagram");
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!windowOpen) {
    return (
      <p
        className="rounded-xl border bg-[#EDE4D3]/60 px-3 py-2.5 text-sm text-[#1F2A1F] max-md:rounded-2xl max-md:bg-white max-md:shadow-sm"
        style={{ borderColor: SAND }}
      >
        {t("windowClosed")}
      </p>
    );
  }
  if (!canReply) return null;

  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/instagram/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, text: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(
          body?.error === "window_closed"
            ? t("replyWindowClosed")
            : t("replyError")
        );
        return;
      }
      setText("");
      router.refresh();
    } catch {
      setError(t("replyError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("replyPlaceholder")}
          rows={1}
          maxLength={1000}
          className={`${inputClass} max-h-32 min-h-11 flex-1 resize-none max-md:rounded-[24px] max-md:px-4 max-md:py-3 max-md:shadow-sm`}
          style={{ borderColor: SAND }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !text.trim()}
          aria-label={t("send")}
          className={`${buttonClass} max-md:h-11 max-md:w-11 max-md:shrink-0 max-md:p-0 max-md:shadow-sm`}
          style={{ background: PINE }}
        >
          <Send className="hidden h-5 w-5 max-md:block" aria-hidden />
          <span className="max-md:hidden">{busy ? t("sending") : t("send")}</span>
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** WhatsApp/IG-style list stamp: time today, weekday this week, else date. */
function listTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay)
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const days = Math.floor(
    (new Date(now.toDateString()).getTime() -
      new Date(d.toDateString()).getTime()) /
      86_400_000,
  );
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

export function InstagramInbox({
  conversations,
  selected,
  messages,
  demo,
  canReply,
  windowOpen,
  explicitSelection = false,
}: {
  conversations: IgConversationSummary[];
  selected: IgConversationSummary | null;
  messages: IgMessageRow[];
  demo: boolean;
  canReply: boolean;
  /** Computed server-side (24h window) to keep render pure. */
  windowOpen: boolean;
  /** True when ?c= named the open thread — mobile shows thread only then. */
  explicitSelection?: boolean;
}) {
  const t = useTranslations("Instagram");
  const tThread = useTranslations("Inbox.messageThread");
  const tList = useTranslations("Inbox.conversationList");
  // Mobile DM list search + All/Unread chips (desktop split unchanged).
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<"all" | "unread">("all");
  const visibleConversations = conversations.filter((conv) => {
    if (chip === "unread" && conv.unreadCount === 0) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [conv.username, conv.name, conv.lastMessagePreview]
      .filter(Boolean)
      .some((v) => v!.toLowerCase().includes(q));
  });

  const dayLabel = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return tThread("today");
    if (d.toDateString() === yesterday.toDateString())
      return tThread("yesterday");
    return d.toLocaleDateString([], {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  };
  const messageGroups: { day: string; label: string; items: IgMessageRow[] }[] =
    [];
  for (const message of messages) {
    const day = new Date(message.createdAt).toDateString();
    const last = messageGroups[messageGroups.length - 1];
    if (last && last.day === day) last.items.push(message);
    else
      messageGroups.push({
        day,
        label: dayLabel(message.createdAt),
        items: [message],
      });
  }

  return (
    <div className="grid gap-4 max-md:gap-0 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section
        aria-label={t("conversationsTitle")}
        className={`overflow-hidden rounded-2xl border bg-white max-md:rounded-none max-md:border-0 ${explicitSelection ? "max-md:hidden" : ""}`}
        style={{ borderColor: SAND }}
      >
        <h2
          className="px-4 py-3 text-sm font-semibold tracking-wide uppercase max-md:hidden"
          style={{ color: PINE }}
        >
          {t("conversationsTitle")}
        </h2>
        <div className="sticky top-0 z-10 space-y-3 bg-white px-4 pt-3 pb-2 md:hidden">
          <div className="relative">
            <Search
              className="absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 opacity-50"
              aria-hidden
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tList("searchPlaceholder")}
              aria-label={tList("searchPlaceholder")}
              className="h-11 w-full touch-manipulation rounded-full bg-[#EDE4D3]/70 pr-4 pl-11 text-base text-[#0B0F0D] outline-none placeholder:opacity-60"
            />
          </div>
          <div className="flex items-center gap-2" role="group">
            {(["all", "unread"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={chip === value}
                onClick={() => setChip(value)}
                className="inline-flex min-h-9 touch-manipulation items-center rounded-full px-4 text-sm font-medium"
                style={
                  chip === value
                    ? { background: PINE, color: "#FFFAF0" }
                    : { background: "#EDE4D3", color: FOREST }
                }
              >
                {value === "all" ? tList("filterAll") : tList("filterUnread")}
              </button>
            ))}
          </div>
        </div>
        {visibleConversations.length === 0 ? (
          <p className="px-4 pb-4 text-sm opacity-70">{t("noConversations")}</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: "#EDE4D3" }}>
            {visibleConversations.map((conv) => {
              const isSelected = selected?.id === conv.id;
              return (
                <li key={conv.id}>
                  <Link
                    href={`/instagram?tab=inbox&c=${encodeURIComponent(conv.id)}`}
                    aria-current={isSelected ? "true" : undefined}
                    className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-[#FFFAF0] max-md:py-2.5 max-md:active:bg-[#FFFAF0]"
                    style={isSelected ? { background: "#EDE4D3" } : undefined}
                  >
                    <span
                      aria-hidden
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white max-md:h-12 max-md:w-12 max-md:text-base"
                      style={{ background: PINE }}
                    >
                      {(conv.username ?? conv.name ?? "?")
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-sm font-semibold text-[#0B0F0D] max-md:text-[15px] ${conv.unreadCount > 0 ? "max-md:font-bold" : ""}`}
                        >
                          {conv.username
                            ? `@${conv.username}`
                            : (conv.name ?? conv.igsid)}
                        </span>
                        {conv.lastMessageAt && (
                          <span
                            className={`hidden shrink-0 text-xs max-md:block ${conv.unreadCount > 0 ? "font-semibold" : "opacity-60"}`}
                            style={
                              conv.unreadCount > 0 ? { color: PINE } : undefined
                            }
                          >
                            {listTime(conv.lastMessageAt)}
                          </span>
                        )}
                      </span>
                      <span
                        className={`block truncate text-sm opacity-70 ${conv.unreadCount > 0 ? "max-md:font-medium max-md:text-[#0B0F0D] max-md:opacity-100" : ""}`}
                      >
                        {conv.lastMessagePreview ?? ""}
                      </span>
                    </span>
                    {conv.unreadCount > 0 && (
                      <span
                        aria-label={t("unread", { count: conv.unreadCount })}
                        className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white max-md:px-1.5 max-md:text-[11px]"
                        style={{ background: PINE }}
                      >
                        {conv.unreadCount > 9 ? "9+" : conv.unreadCount}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        className={`flex min-h-[20rem] flex-col rounded-2xl border bg-white max-md:min-h-0 max-md:rounded-none max-md:border-0 ${explicitSelection ? "max-md:h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] max-md:animate-in max-md:fade-in max-md:slide-in-from-right-4 max-md:duration-200" : "max-md:hidden"}`}
        style={{ borderColor: SAND }}
      >
        {!selected ? (
          <p className="m-auto px-4 py-10 text-center text-sm opacity-70">
            {t("selectConversation")}
          </p>
        ) : (
          <>
            <header
              className="flex items-center gap-2 border-b px-4 py-3 max-md:px-2 max-md:py-2"
              style={{ borderColor: "#EDE4D3" }}
            >
              <Link
                href="/instagram?tab=inbox"
                aria-label={tThread("backToConversations")}
                className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#0B0F0D] active:bg-[#EDE4D3] max-md:flex"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </Link>
              <span
                aria-hidden
                className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white max-md:flex"
                style={{ background: PINE }}
              >
                {(selected.username ?? selected.name ?? "?")
                  .charAt(0)
                  .toUpperCase()}
              </span>
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-semibold max-md:text-[15px]"
                  style={{ color: FOREST }}
                >
                  {selected.username
                    ? `@${selected.username}`
                    : (selected.name ?? selected.igsid)}
                </p>
                {!demo && (
                  <p className="mt-0.5 truncate text-xs opacity-70">
                    {windowOpen && selected.windowExpiresAt
                      ? t("windowOpen", {
                          time: new Date(
                            selected.windowExpiresAt
                          ).toLocaleString(),
                        })
                      : t("windowClosed")}
                  </p>
                )}
              </div>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-4 py-4 max-md:bg-[#FFFAF0] max-md:px-3 max-md:py-3">
              {messages.length === 0 ? (
                <p className="m-auto text-sm opacity-60">
                  {selected.lastMessagePreview ?? t("selectConversation")}
                </p>
              ) : (
                messageGroups.map((group) => (
                  <div key={group.day} className="flex flex-col gap-2 max-md:gap-1.5">
                    <div className="mb-2 flex items-center justify-center">
                      <span className="rounded-full bg-[#EDE4D3] px-3 py-1 text-[10px] font-medium opacity-80 max-md:rounded-lg max-md:bg-white max-md:py-1.5 max-md:text-[11px] max-md:opacity-100 max-md:shadow-sm">
                        {group.label}
                      </span>
                    </div>
                    {group.items.map((message) => (
                      <div
                        key={message.id}
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap max-md:max-w-[82%] max-md:px-2.5 max-md:py-1.5 max-md:shadow-sm sm:max-w-[75%] ${
                          message.direction === "outbound"
                            ? "self-end rounded-br-md bg-[#3E5A3F] text-white max-md:rounded-br-[4px]"
                            : "self-start rounded-bl-md bg-[#EDE4D3] text-[#0B0F0D] max-md:rounded-bl-[4px] max-md:bg-white"
                        }`}
                      >
                        {message.body ?? `[${message.messageType}]`}
                        <span
                          className={`mt-1 block text-[10px] opacity-70 ${message.direction === "outbound" ? "text-right" : ""}`}
                        >
                          {new Date(message.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
            <div
              className="border-t px-4 py-3 max-md:border-t-0 max-md:bg-[#FFFAF0] max-md:px-2 max-md:pt-1 max-md:pb-2"
              style={{ borderColor: "#EDE4D3" }}
            >
              {demo ? (
                <p className="text-sm opacity-70">{t("demoNote")}</p>
              ) : (
                <ReplyBox
                  conversationId={selected.id}
                  windowOpen={windowOpen}
                  canReply={canReply}
                />
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------
// Comment-to-DM rules: list + create/edit form + toggle/delete
// ---------------------------------------------------------------

interface RuleFormState {
  id: string | null;
  name: string;
  keyword: string;
  matchType: "exact" | "contains";
  scope: "all" | "media";
  mediaId: string;
  publicReplyText: string;
  privateDmText: string;
  buttonTitle: string;
  buttonUrl: string;
  isActive: boolean;
}

const emptyForm: RuleFormState = {
  id: null,
  name: "",
  keyword: "",
  matchType: "exact",
  scope: "all",
  mediaId: "",
  publicReplyText: "",
  privateDmText: "",
  buttonTitle: "",
  buttonUrl: "",
  isActive: true,
};

function formFromRule(rule: IgCommentRule): RuleFormState {
  return {
    id: rule.id,
    name: rule.name,
    keyword: rule.keyword,
    matchType: rule.matchType,
    scope: rule.mediaId ? "media" : "all",
    mediaId: rule.mediaId ?? "",
    publicReplyText: rule.publicReplyText ?? "",
    privateDmText: rule.privateDmText,
    buttonTitle: rule.buttonTitle ?? "",
    buttonUrl: rule.buttonUrl ?? "",
    isActive: rule.isActive,
  };
}

export function InstagramRules({
  rules,
  canManage,
  readOnly,
}: {
  rules: IgCommentRule[];
  canManage: boolean;
  readOnly: boolean;
}) {
  const t = useTranslations("Instagram");
  const router = useRouter();
  const [form, setForm] = useState<RuleFormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = canManage && !readOnly;

  const errorMessage = (code: string | undefined): string => {
    switch (code) {
      case "keyword_required":
        return t("errorKeywordRequired");
      case "dm_required":
        return t("errorDmRequired");
      case "button_pair_required":
        return t("errorButtonPair");
      case "button_url_invalid":
        return t("errorButtonUrl");
      case "media_id_invalid":
        return t("errorMediaId");
      case "setup_table":
        return t("errorSetupTable");
      default:
        return t("ruleError");
    }
  };

  const save = async () => {
    if (!form || busy) return;
    setBusy(true);
    setError(null);
    const payload = {
      id: form.id ?? undefined,
      name: form.name.trim() || undefined,
      keyword: form.keyword.trim(),
      matchType: form.matchType,
      mediaId: form.scope === "media" ? form.mediaId.trim() : null,
      publicReplyText: form.publicReplyText.trim() || null,
      privateDmText: form.privateDmText.trim(),
      buttonTitle: form.buttonTitle.trim() || null,
      buttonUrl: form.buttonUrl.trim() || null,
      isActive: form.isActive,
    };
    try {
      const res = await fetch("/api/instagram/rules", {
        method: form.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(errorMessage(body?.error));
        return;
      }
      setForm(null);
      router.refresh();
    } catch {
      setError(t("ruleError"));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (rule: IgCommentRule) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/instagram/rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rule.id, isActive: !rule.isActive }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(errorMessage(body?.error));
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (rule: IgCommentRule) => {
    if (!window.confirm(t("deleteConfirm"))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/instagram/rules", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rule.id }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(errorMessage(body?.error));
        return;
      }
      if (form?.id === rule.id) setForm(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, node: React.ReactNode, hint?: string) => (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <span className="mt-1 block">{node}</span>
      {hint && <span className="mt-1 block text-xs opacity-70">{hint}</span>}
    </label>
  );

  return (
    <section
      className="rounded-2xl border bg-white p-4 sm:p-5"
      style={{ borderColor: SAND }}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold" style={{ color: FOREST }}>
            {t("rulesTitle")}
          </h2>
          <p className="mt-1 text-sm opacity-70">{t("rulesSubtitle")}</p>
        </div>
        {editable && !form && (
          <button
            type="button"
            onClick={() => setForm(emptyForm)}
            className={buttonClass}
            style={{ background: PINE }}
          >
            {t("newRule")}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {rules.length === 0 && !form ? (
        <p className="mt-4 text-sm opacity-70">{t("noRules")}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="rounded-2xl border p-4"
              style={{ borderColor: "#EDE4D3", background: "#FFFAF0" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-full px-2.5 py-1 text-xs font-bold tracking-wide text-white uppercase"
                  style={{ background: rule.isActive ? PINE : "#8CA98C" }}
                >
                  {rule.keyword}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#0B0F0D]">
                  {rule.name}
                </span>
                <span className="text-xs opacity-70">
                  {rule.isActive ? t("active") : t("inactive")} ·{" "}
                  {rule.matchType === "exact"
                    ? t("matchExact")
                    : t("matchContains")}{" "}
                  ·{" "}
                  {rule.mediaId
                    ? `${t("mediaId")} ${rule.mediaId}`
                    : t("scopeAll")}
                </span>
              </div>
              <p className="mt-2 text-sm break-words whitespace-pre-wrap opacity-80">
                {rule.privateDmText}
              </p>
              {rule.publicReplyText && (
                <p className="mt-1 text-sm break-words opacity-60">
                  {t("publicReply")}: {rule.publicReplyText}
                </p>
              )}
              {editable && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setForm(formFromRule(rule))}
                    className="inline-flex min-h-11 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50"
                    style={{ borderColor: SAND, color: FOREST }}
                  >
                    {t("editRule")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggle(rule)}
                    aria-pressed={rule.isActive}
                    className="inline-flex min-h-11 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50"
                    style={{ borderColor: SAND, color: FOREST }}
                  >
                    {rule.isActive ? t("inactive") : t("active")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(rule)}
                    className="inline-flex min-h-11 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50"
                    style={{ borderColor: SAND }}
                  >
                    {t("deleteRule")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {form && editable && (
        <form
          className="mt-5 grid gap-4 rounded-2xl border p-4 sm:grid-cols-2"
          style={{ borderColor: SAND }}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {field(
            t("keyword"),
            <input
              value={form.keyword}
              onChange={(e) => setForm({ ...form, keyword: e.target.value })}
              className={inputClass}
              style={{ borderColor: SAND }}
              maxLength={64}
              required
            />,
            t("keywordHint")
          )}
          {field(
            t("ruleName"),
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputClass}
              style={{ borderColor: SAND }}
              maxLength={80}
            />
          )}
          {field(
            t("matchType"),
            <select
              value={form.matchType}
              onChange={(e) =>
                setForm({
                  ...form,
                  matchType: e.target.value as "exact" | "contains",
                })
              }
              className={inputClass}
              style={{ borderColor: SAND }}
            >
              <option value="exact">{t("matchExact")}</option>
              <option value="contains">{t("matchContains")}</option>
            </select>
          )}
          {field(
            t("scope"),
            <select
              value={form.scope}
              onChange={(e) =>
                setForm({ ...form, scope: e.target.value as "all" | "media" })
              }
              className={inputClass}
              style={{ borderColor: SAND }}
            >
              <option value="all">{t("scopeAll")}</option>
              <option value="media">{t("scopeMedia")}</option>
            </select>
          )}
          {form.scope === "media" &&
            field(
              t("mediaId"),
              <input
                value={form.mediaId}
                onChange={(e) => setForm({ ...form, mediaId: e.target.value })}
                className={inputClass}
                style={{ borderColor: SAND }}
                inputMode="numeric"
                required
              />,
              t("mediaIdHint")
            )}
          <div className="sm:col-span-2">
            {field(
              t("privateDm"),
              <textarea
                value={form.privateDmText}
                onChange={(e) =>
                  setForm({ ...form, privateDmText: e.target.value })
                }
                className={`${inputClass} resize-none`}
                style={{ borderColor: SAND }}
                rows={3}
                maxLength={1000}
                required
              />,
              t("privateDmHint")
            )}
          </div>
          <div className="sm:col-span-2">
            {field(
              t("publicReply"),
              <input
                value={form.publicReplyText}
                onChange={(e) =>
                  setForm({ ...form, publicReplyText: e.target.value })
                }
                className={inputClass}
                style={{ borderColor: SAND }}
                maxLength={300}
              />,
              t("publicReplyHint")
            )}
          </div>
          {field(
            t("buttonTitle"),
            <input
              value={form.buttonTitle}
              onChange={(e) =>
                setForm({ ...form, buttonTitle: e.target.value })
              }
              className={inputClass}
              style={{ borderColor: SAND }}
              maxLength={20}
            />
          )}
          {field(
            t("buttonUrl"),
            <input
              value={form.buttonUrl}
              onChange={(e) => setForm({ ...form, buttonUrl: e.target.value })}
              className={inputClass}
              style={{ borderColor: SAND }}
              type="url"
              placeholder="https://…"
            />
          )}
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-[#1F2A1F]">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-5 w-5 shrink-0 accent-[#3E5A3F]"
            />
            {t("active")}
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <button
              type="button"
              onClick={() => setForm(null)}
              className="inline-flex min-h-11 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold"
              style={{ borderColor: SAND, color: FOREST }}
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={buttonClass}
              style={{ background: PINE }}
            >
              {busy ? t("saving") : t("save")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// ---------------------------------------------------------------
// Trigger log
// ---------------------------------------------------------------

export function InstagramLog({ events }: { events: IgCommentEvent[] }) {
  const t = useTranslations("Instagram");
  return (
    <section
      className="rounded-2xl border bg-white p-4 sm:p-5"
      style={{ borderColor: SAND }}
    >
      <h2 className="text-base font-semibold" style={{ color: FOREST }}>
        {t("logTitle")}
      </h2>
      {events.length === 0 ? (
        <p className="mt-3 text-sm opacity-70">{t("noEvents")}</p>
      ) : (
        <ul
          className="mt-3 flex flex-col divide-y"
          style={{ borderColor: "#EDE4D3" }}
        >
          {events.map((event) => (
            <li
              key={event.id}
              className="flex flex-wrap items-center gap-2 py-3"
            >
              <span
                className="rounded-full px-2.5 py-1 text-xs font-semibold text-white"
                style={{
                  background:
                    event.status === "sent"
                      ? PINE
                      : event.status === "failed"
                        ? "#B3261E"
                        : "#8CA98C",
                }}
              >
                {t(`eventStatus_${event.status}` as never)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">
                {event.commenterUsername
                  ? `${t("commentBy", { username: event.commenterUsername })} · `
                  : ""}
                {event.commentText ?? ""}
                {event.error ? ` · ${event.error}` : ""}
              </span>
              <span className="text-xs opacity-60">
                {new Date(event.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
