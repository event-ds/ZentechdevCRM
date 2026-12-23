"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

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
        className="rounded-xl border bg-[#EDE4D3]/60 px-3 py-2.5 text-sm text-[#1F2A1F]"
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
          rows={2}
          maxLength={1000}
          className={`${inputClass} min-h-11 flex-1 resize-none`}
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
          className={buttonClass}
          style={{ background: PINE }}
        >
          {busy ? t("sending") : t("send")}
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

export function InstagramInbox({
  conversations,
  selected,
  messages,
  demo,
  canReply,
  windowOpen,
}: {
  conversations: IgConversationSummary[];
  selected: IgConversationSummary | null;
  messages: IgMessageRow[];
  demo: boolean;
  canReply: boolean;
  /** Computed server-side (24h window) to keep render pure. */
  windowOpen: boolean;
}) {
  const t = useTranslations("Instagram");

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section
        aria-label={t("conversationsTitle")}
        className="overflow-hidden rounded-2xl border bg-white"
        style={{ borderColor: SAND }}
      >
        <h2
          className="px-4 py-3 text-sm font-semibold tracking-wide uppercase"
          style={{ color: PINE }}
        >
          {t("conversationsTitle")}
        </h2>
        {conversations.length === 0 ? (
          <p className="px-4 pb-4 text-sm opacity-70">{t("noConversations")}</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: "#EDE4D3" }}>
            {conversations.map((conv) => {
              const isSelected = selected?.id === conv.id;
              return (
                <li key={conv.id}>
                  <Link
                    href={`/instagram?tab=inbox&c=${encodeURIComponent(conv.id)}`}
                    aria-current={isSelected ? "true" : undefined}
                    className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-[#FFFAF0]"
                    style={isSelected ? { background: "#EDE4D3" } : undefined}
                  >
                    <span
                      aria-hidden
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
                      style={{ background: PINE }}
                    >
                      {(conv.username ?? conv.name ?? "?")
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[#0B0F0D]">
                        {conv.username
                          ? `@${conv.username}`
                          : (conv.name ?? conv.igsid)}
                      </span>
                      <span className="block truncate text-sm opacity-70">
                        {conv.lastMessagePreview ?? ""}
                      </span>
                    </span>
                    {conv.unreadCount > 0 && (
                      <span
                        aria-label={t("unread", { count: conv.unreadCount })}
                        className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                        style={{ background: BRONZE }}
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
        className="flex min-h-[20rem] flex-col rounded-2xl border bg-white"
        style={{ borderColor: SAND }}
      >
        {!selected ? (
          <p className="m-auto px-4 py-10 text-center text-sm opacity-70">
            {t("selectConversation")}
          </p>
        ) : (
          <>
            <header
              className="border-b px-4 py-3"
              style={{ borderColor: "#EDE4D3" }}
            >
              <p
                className="truncate text-sm font-semibold"
                style={{ color: FOREST }}
              >
                {selected.username
                  ? `@${selected.username}`
                  : (selected.name ?? selected.igsid)}
              </p>
              {!demo && (
                <p className="mt-0.5 text-xs opacity-70">
                  {windowOpen && selected.windowExpiresAt
                    ? t("windowOpen", {
                        time: new Date(
                          selected.windowExpiresAt
                        ).toLocaleString(),
                      })
                    : t("windowClosed")}
                </p>
              )}
            </header>
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-4">
              {messages.length === 0 ? (
                <p className="m-auto text-sm opacity-60">
                  {selected.lastMessagePreview ?? t("selectConversation")}
                </p>
              ) : (
                messages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap sm:max-w-[75%] ${
                      message.direction === "outbound"
                        ? "self-end text-white"
                        : "self-start text-[#0B0F0D]"
                    }`}
                    style={{
                      background:
                        message.direction === "outbound" ? PINE : "#EDE4D3",
                    }}
                  >
                    {message.body ?? `[${message.messageType}]`}
                    <span className="mt-1 block text-[10px] opacity-70">
                      {new Date(message.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div
              className="border-t px-4 py-3"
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
