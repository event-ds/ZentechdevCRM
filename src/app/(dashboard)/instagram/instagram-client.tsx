'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Lock,
  Search,
  Send,
  X,
  Zap,
} from 'lucide-react';

import { igContactDisplayName } from '@/lib/instagram/graph';
import {
  demoMessages,
  type IgCommentEvent,
  type IgCommentRule,
  type IgConversationSummary,
  type IgMessageRow,
} from '@/lib/instagram/types';

const SAND = '#D9C7A3';
const FOREST = '#1F2A1F';
const PINE = '#3E5A3F';
const BRONZE = '#B08D57';
/** Instagram story-ring / DM gradient. */
const IG_GRADIENT =
  'linear-gradient(45deg, #F9CE34 0%, #EE2A7B 55%, #6228D7 100%)';

const buttonClass =
  'inline-flex min-h-11 touch-manipulation items-center justify-center rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const inputClass =
  'min-h-11 w-full touch-manipulation rounded-xl border bg-white px-3 py-2 text-base text-[#0B0F0D] sm:text-sm';
const labelClass = 'block text-sm font-medium text-[#1F2A1F]';

/** Instagram-style avatar: gradient ring, white gap, initial inside. */
function IgAvatar({
  label,
  photoUrl,
  innerClass = 'h-10 w-10 text-sm max-md:h-12 max-md:w-12 max-md:text-base',
}: {
  label: string;
  photoUrl?: string | null;
  innerClass?: string;
}) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 rounded-full p-[2.5px]"
      style={{ background: IG_GRADIENT }}
    >
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt=""
          loading="lazy"
          className={`rounded-full border-2 border-white object-cover ${innerClass}`}
        />
      ) : (
        <span
          className={`flex items-center justify-center rounded-full border-2 border-white font-semibold text-white ${innerClass}`}
          style={{ background: PINE }}
        >
          {(label || '?').replace(/^@/, '').charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

/** Small "DEMO DATA" chip so demo rows are never mistaken for live. */
function DemoChip() {
  const t = useTranslations('Instagram');
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wider text-white uppercase"
      style={{ background: IG_GRADIENT }}
    >
      {t('demoData')}
    </span>
  );
}

export type InstagramTabId = 'inbox' | 'rules' | 'log';

/**
 * Keep-alive tab switcher: all three panels are rendered once from
 * data loaded in a single server round-trip and stay mounted
 * (hidden), so switching Inbox / Rules / Log is instant state —
 * no navigation, no refetch waterfall. The URL ?tab= is updated
 * with replaceState for deep links. Fresh data arrives via a
 * throttled background router.refresh() on window focus, which
 * preserves client state (search, open rule form, scroll).
 */
export function InstagramTabs({
  initialTab,
  labels,
  navLabel,
  hideNavOnMobile = false,
  panels,
}: {
  initialTab: InstagramTabId;
  labels: Record<InstagramTabId, string>;
  navLabel: string;
  hideNavOnMobile?: boolean;
  panels: Record<InstagramTabId, ReactNode>;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<InstagramTabId>(initialTab);
  const lastRefresh = useRef(0);

  useEffect(() => {
    const onFocus = () => {
      const now = Date.now();
      if (now - lastRefresh.current < 25_000) return;
      lastRefresh.current = now;
      router.refresh();
    };
    window.addEventListener('focus', onFocus);
    // Live inbox: new DMs/comment events appear without manual reload.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') onFocus();
    }, 30_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(timer);
    };
  }, [router]);

  const select = (next: InstagramTabId) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url);
  };

  const ids: InstagramTabId[] = ['inbox', 'rules', 'log'];
  return (
    <>
      <nav
        aria-label={navLabel}
        className={`mt-4 flex w-full min-w-0 gap-2 pb-1 max-md:grid max-md:grid-cols-3 max-md:px-4 ${hideNavOnMobile ? 'max-md:hidden' : ''}`}
      >
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => select(id)}
            className="inline-flex min-h-11 min-w-0 touch-manipulation items-center justify-center rounded-full border px-4 py-2 text-center text-sm leading-tight font-semibold whitespace-nowrap transition-colors max-md:w-full max-md:px-1.5 max-md:text-[13px] max-md:whitespace-normal"
            style={
              tab === id
                ? { background: FOREST, borderColor: FOREST, color: '#FFFAF0' }
                : { background: '#FFFFFF', borderColor: SAND, color: FOREST }
            }
          >
            {labels[id]}
          </button>
        ))}
      </nav>
      {ids.map((id) => (
        <div key={id} hidden={tab !== id} aria-hidden={tab !== id}>
          {panels[id]}
        </div>
      ))}
    </>
  );
}

/** Copy-to-clipboard button for the setup URLs rendered by page.tsx. */
export function InstagramCopyButton({ value }: { value: string }) {
  const t = useTranslations('Instagram');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-live="polite"
      className="inline-flex min-h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-full border bg-white px-3.5 py-2 text-sm font-semibold"
      style={{ borderColor: SAND, color: copied ? PINE : FOREST }}
    >
      {copied ? (
        <Check className="h-4 w-4" aria-hidden />
      ) : (
        <Copy className="h-4 w-4" aria-hidden />
      )}
      {copied ? t('copied') : t('copy')}
    </button>
  );
}

// ---------------------------------------------------------------
// Connect / disconnect controls (mirrors MetaAdsControls)
// ---------------------------------------------------------------

export function InstagramControls({
  connected,
  canManage,
  disabledReason,
}: {
  connected: boolean;
  canManage: boolean;
  /** When set, Connect is disabled (reason as tooltip) with a hint. */
  disabledReason?: string | null;
}) {
  const t = useTranslations('Instagram');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!canManage) return null;

  const disconnect = async () => {
    if (!window.confirm(t('disconnectConfirm'))) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch('/api/instagram/disconnect', {
        method: 'POST',
      });
      if (!res.ok) throw new Error('disconnect_failed');
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {disabledReason ? (
        <button
          type="button"
          disabled
          title={disabledReason}
          aria-disabled="true"
          className={`${buttonClass} max-sm:flex-1`}
          style={{ background: PINE }}
        >
          {connected ? t('reconnect') : t('connect')}
        </button>
      ) : (
        <a
          href="/api/instagram/connect"
          className={`${buttonClass} max-sm:flex-1`}
          style={{ background: PINE }}
        >
          {connected ? t('reconnect') : t('connect')}
        </a>
      )}
      {connected && (
        <button
          type="button"
          onClick={() => void disconnect()}
          disabled={busy}
          className={`${buttonClass} max-sm:flex-1`}
          style={{ background: BRONZE }}
        >
          {t('disconnect')}
        </button>
      )}
      {disabledReason && (
        <p className="w-full text-xs opacity-70">{t('connectDisabledHint')}</p>
      )}
      {failed && (
        <p role="alert" className="w-full text-sm text-red-700">
          {t('replyError')}
        </p>
      )}
    </div>
  );
}

/**
 * ZenDev tools — the ONLY entry point on the client Instagram tab:
 * a floating button (above the mobile bottom nav) opening a pop-up.
 * The pop-up is password-gated with the existing ZenDev session
 * (/api/zendev/status + /api/zendev/unlock); only after unlocking
 * does it show Connect/Reconnect/Disconnect + connection status.
 * Clients see a clean tab; ZenTechDev developers manage setup here.
 * Connect/disconnect APIs are also ZenDev-gated server-side.
 */
export function InstagramZenDevTools({
  connected,
  username,
  lastSyncedAt,
  tokenExpiresAt,
  lastError,
  canManage,
  disabledReason,
}: {
  connected: boolean;
  username: string | null;
  lastSyncedAt: string | null;
  tokenExpiresAt: string | null;
  lastError: string | null;
  canManage: boolean;
  disabledReason?: string | null;
}) {
  const t = useTranslations('Instagram');
  const tZen = useTranslations('ZenDev');
  const [open, setOpen] = useState(false);
  const [gate, setGate] = useState<'checking' | 'locked' | 'unlocked'>(
    'checking'
  );
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openPopup = async () => {
    setOpen(true);
    setError(null);
    setGate('checking');
    try {
      const res = await fetch('/api/zendev/status', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        unlocked?: boolean;
      };
      setGate(data.unlocked ? 'unlocked' : 'locked');
    } catch {
      setGate('locked');
    }
  };

  const unlock = async () => {
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/zendev/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        setPassword('');
        setGate('unlocked');
      } else {
        setError(
          res.status === 401 || res.status === 403
            ? tZen('wrongPassword')
            : tZen('unlockError')
        );
      }
    } catch {
      setError(tZen('unlockError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void openPopup()}
        aria-label={t('zendevTools')}
        className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 inline-flex min-h-11 touch-manipulation items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold text-[#FFFAF0] shadow-lg md:right-6 md:bottom-6"
        style={{ background: FOREST }}
      >
        <Lock className="h-4 w-4" aria-hidden />
        {t('zendevTools')}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('zendevTools')}
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#FFFAF0] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-[#0B0F0D] shadow-xl sm:rounded-3xl sm:pb-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  className="flex items-center gap-2 text-lg font-bold"
                  style={{ color: FOREST }}
                >
                  <Lock className="h-5 w-5" aria-hidden />
                  {t('zendevTools')}
                </h2>
                <p className="mt-0.5 text-sm opacity-70">
                  {t('zendevToolsDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="inline-flex min-h-11 min-w-11 shrink-0 touch-manipulation items-center justify-center rounded-full border bg-white"
                style={{ borderColor: SAND, color: FOREST }}
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>

            {gate === 'checking' && (
              <p className="mt-5 text-sm opacity-70">{tZen('loading')}</p>
            )}

            {gate === 'locked' && (
              <form
                className="mt-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void unlock();
                }}
              >
                <label
                  htmlFor="ig-zendev-password"
                  className="text-xs font-semibold tracking-wide uppercase opacity-60"
                >
                  {tZen('passwordLabel')}
                </label>
                <input
                  id="ig-zendev-password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={tZen('passwordPlaceholder')}
                  autoComplete="current-password"
                  className={`${inputClass} mt-2`}
                  style={{ borderColor: SAND }}
                />
                {error && (
                  <p role="alert" className="mt-2 text-sm text-red-700">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy || !password}
                  className={`${buttonClass} mt-4 w-full`}
                  style={{ background: FOREST }}
                >
                  {busy ? tZen('unlocking') : tZen('unlock')}
                </button>
              </form>
            )}

            {gate === 'unlocked' && (
              <div className="mt-5 space-y-3 text-sm">
                <p className="font-semibold">
                  {connected
                    ? t('connectedAs', { username: username ?? '' })
                    : t('notConnected')}
                </p>
                {lastSyncedAt && (
                  <p className="opacity-70">
                    {t('lastSynced', {
                      time: new Date(lastSyncedAt).toLocaleString(),
                    })}
                  </p>
                )}
                {tokenExpiresAt && (
                  <p className="opacity-70">
                    {t('tokenExpires', {
                      date: new Date(tokenExpiresAt).toLocaleDateString(),
                    })}
                  </p>
                )}
                {lastError && (
                  <p className="text-red-700">
                    {t('lastError', { code: lastError })}
                  </p>
                )}
                <p className="opacity-70">{t('subtitle')}</p>
                <InstagramControls
                  connected={connected}
                  canManage={canManage}
                  disabledReason={disabledReason}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </>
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
  const t = useTranslations('Instagram');
  const router = useRouter();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!windowOpen) {
    return (
      <p
        className="rounded-xl border bg-[#EDE4D3]/60 px-3 py-2.5 text-sm text-[#1F2A1F] max-md:rounded-2xl max-md:bg-white max-md:shadow-sm"
        style={{ borderColor: SAND }}
      >
        {t('windowClosed')}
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
      const res = await fetch('/api/instagram/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId, text: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(
          body?.error === 'window_closed'
            ? t('replyWindowClosed')
            : t('replyError')
        );
        return;
      }
      setText('');
      router.refresh();
    } catch {
      setError(t('replyError'));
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
          placeholder={t('replyPlaceholder')}
          rows={1}
          maxLength={1000}
          className={`${inputClass} max-h-32 min-h-11 flex-1 resize-none max-md:rounded-[24px] max-md:px-4 max-md:py-3 max-md:shadow-sm`}
          style={{ borderColor: SAND }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !text.trim()}
          aria-label={t('send')}
          className={`${buttonClass} max-md:h-11 max-md:w-11 max-md:shrink-0 max-md:p-0 max-md:shadow-sm`}
          style={{ background: PINE }}
        >
          <Send className="hidden h-5 w-5 max-md:block" aria-hidden />
          <span className="max-md:hidden">
            {busy ? t('sending') : t('send')}
          </span>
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
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay)
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = Math.floor(
    (new Date(now.toDateString()).getTime() -
      new Date(d.toDateString()).getTime()) /
      86_400_000
  );
  if (days < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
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
  const t = useTranslations('Instagram');
  const tThread = useTranslations('Inbox.messageThread');
  const tList = useTranslations('Inbox.conversationList');
  // Mobile DM list search + All/Unread chips (desktop split unchanged).
  const [search, setSearch] = useState('');
  const [chip, setChip] = useState<'all' | 'unread'>('all');
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  const threadRef = useRef<HTMLDivElement | null>(null);
  const visibleConversations = conversations.filter((conv) => {
    if (chip === 'unread' && (conv.unreadCount === 0 || readIds.has(conv.id)))
      return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [conv.username, conv.name, conv.lastMessagePreview]
      .filter(Boolean)
      .some((v) => v!.toLowerCase().includes(q));
  });

  // Setup/demo state: show the canned thread for the demo conversation
  // instead of an empty pane (live messages always win when present).
  const effectiveMessages =
    demo && messages.length === 0 && selected
      ? (demoMessages[selected.id] ?? [])
      : messages;

  // Open thread at the newest message, like Instagram/WhatsApp.
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selected?.id, effectiveMessages.length]);

  // Opening a thread clears its unread badge (server + local).
  useEffect(() => {
    if (demo || !selected || selected.unreadCount === 0) return;
    if (!explicitSelection && window.innerWidth < 768) return;
    void fetch('/api/instagram/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: selected.id }),
    }).catch(() => undefined);
  }, [demo, explicitSelection, selected]);

  const dayLabel = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return tThread('today');
    if (d.toDateString() === yesterday.toDateString())
      return tThread('yesterday');
    return d.toLocaleDateString([], {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  };
  const messageGroups: { day: string; label: string; items: IgMessageRow[] }[] =
    [];
  for (const message of effectiveMessages) {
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
    <div className="grid w-full min-w-0 grid-cols-1 gap-4 max-md:gap-0 lg:h-[calc(100dvh-15rem)] lg:min-h-[24rem] lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section
        aria-label={t('conversationsTitle')}
        className={`min-w-0 overflow-hidden rounded-2xl border bg-white max-md:overflow-visible max-md:rounded-none max-md:border-0 max-md:pb-24 lg:min-h-0 lg:overflow-y-auto ${explicitSelection ? 'max-md:hidden' : ''}`}
        style={{ borderColor: SAND }}
      >
        <div className="flex items-center gap-2 px-4 py-3 max-md:hidden">
          <h2
            className="text-sm font-semibold tracking-wide uppercase"
            style={{ color: PINE }}
          >
            {t('conversationsTitle')}
          </h2>
          {demo && <DemoChip />}
        </div>
        {/* Not sticky: a sticky search bar slid over the tabs/header
            while scrolling (reported overlap). It now sits in flow,
            full width, below the Inbox/Comment-to-DM/Trigger tabs. */}
        <div className="w-full min-w-0 space-y-3 bg-white px-4 pt-3 pb-2 md:hidden">
          {demo && (
            <div className="flex">
              <DemoChip />
            </div>
          )}
          <div className="relative w-full min-w-0">
            <Search
              className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 opacity-50"
              aria-hidden
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tList('searchPlaceholder')}
              aria-label={tList('searchPlaceholder')}
              className="box-border h-11 w-full min-w-0 touch-manipulation rounded-full bg-[#EDE4D3]/70 pr-4 pl-11 text-base text-[#0B0F0D] outline-none placeholder:opacity-60"
            />
          </div>
          <div className="flex items-center gap-2" role="group">
            {(['all', 'unread'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={chip === value}
                onClick={() => setChip(value)}
                className="inline-flex min-h-9 touch-manipulation items-center rounded-full px-4 text-sm font-medium"
                style={
                  chip === value
                    ? { background: PINE, color: '#FFFAF0' }
                    : { background: '#EDE4D3', color: FOREST }
                }
              >
                {value === 'all' ? tList('filterAll') : tList('filterUnread')}
              </button>
            ))}
          </div>
        </div>
        {visibleConversations.length === 0 ? (
          <p className="px-4 pb-4 text-sm opacity-70">{t('noConversations')}</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: '#EDE4D3' }}>
            {visibleConversations.map((conv) => {
              const isSelected = selected?.id === conv.id;
              return (
                <li key={conv.id}>
                  <Link
                    href={`/instagram?tab=inbox&c=${encodeURIComponent(conv.id)}`}
                    onClick={() =>
                      setReadIds((prev) => new Set(prev).add(conv.id))
                    }
                    aria-current={isSelected ? 'true' : undefined}
                    className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-[#FFFAF0] max-md:py-2.5 max-md:active:bg-[#FFFAF0]"
                    style={isSelected ? { background: '#EDE4D3' } : undefined}
                  >
                    <IgAvatar
                      label={igContactDisplayName(conv)}
                      photoUrl={conv.profilePic}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span
                          className={`min-w-0 truncate text-sm text-[#0B0F0D] max-md:text-[15px] ${conv.unreadCount > 0 && !readIds.has(conv.id) ? 'font-bold' : 'font-semibold'}`}
                        >
                          {igContactDisplayName(conv)}
                        </span>
                        {conv.lastMessageAt && (
                          <span
                            className={`shrink-0 text-xs ${conv.unreadCount > 0 && !readIds.has(conv.id) ? 'font-bold' : 'opacity-60'}`}
                            style={
                              conv.unreadCount > 0 && !readIds.has(conv.id)
                                ? { color: '#EE2A7B' }
                                : undefined
                            }
                          >
                            {listTime(conv.lastMessageAt)}
                          </span>
                        )}
                      </span>
                      <span
                        className={`block truncate text-sm ${conv.unreadCount > 0 && !readIds.has(conv.id) ? 'font-semibold text-[#0B0F0D]' : 'opacity-70'}`}
                      >
                        {conv.lastMessagePreview ?? ''}
                      </span>
                    </span>
                    {conv.unreadCount > 0 && !readIds.has(conv.id) && (
                      <span
                        aria-label={t('unread', { count: conv.unreadCount })}
                        className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white"
                        style={{ background: IG_GRADIENT }}
                      >
                        {conv.unreadCount > 9 ? '9+' : conv.unreadCount}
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
        className={`flex min-h-[20rem] min-w-0 flex-col rounded-2xl border bg-white max-md:min-h-0 max-md:rounded-none max-md:border-0 ${explicitSelection ? 'max-md:animate-in max-md:fade-in max-md:slide-in-from-right-4 max-md:h-[calc(100dvh-7rem-env(safe-area-inset-bottom)-max(0px,env(safe-area-inset-top)-0.75rem))] max-md:duration-200' : 'max-md:hidden'}`}
        style={{ borderColor: SAND }}
      >
        {!selected ? (
          <p className="m-auto px-4 py-10 text-center text-sm opacity-70">
            {t('selectConversation')}
          </p>
        ) : (
          <>
            <header
              className="flex items-center gap-2 border-b px-4 py-3 max-md:px-2 max-md:py-2"
              style={{ borderColor: '#EDE4D3' }}
            >
              <Link
                href="/instagram?tab=inbox"
                aria-label={tThread('backToConversations')}
                className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#0B0F0D] active:bg-[#EDE4D3] max-md:flex"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </Link>
              <IgAvatar
                label={igContactDisplayName(selected)}
                photoUrl={selected.profilePic}
                innerClass="h-9 w-9 text-sm max-md:h-10 max-md:w-10"
              />
              <div className="min-w-0 flex-1">
                <p
                  className="flex items-center gap-2 truncate text-sm font-semibold max-md:text-[15px]"
                  style={{ color: FOREST }}
                >
                  <span className="min-w-0 truncate">
                    {igContactDisplayName(selected)}
                  </span>
                  {demo && <DemoChip />}
                </p>
                {!demo && (
                  <p className="mt-0.5 truncate text-xs opacity-70">
                    {windowOpen && selected.windowExpiresAt
                      ? t('windowOpen', {
                          time: new Date(
                            selected.windowExpiresAt
                          ).toLocaleString(),
                        })
                      : t('windowClosed')}
                  </p>
                )}
              </div>
            </header>
            <div
              ref={threadRef}
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-4 py-4 max-md:bg-[#FFFAF0] max-md:px-3 max-md:py-3"
            >
              {effectiveMessages.length === 0 ? (
                <p className="m-auto text-sm opacity-60">
                  {selected.lastMessagePreview ?? t('selectConversation')}
                </p>
              ) : (
                messageGroups.map((group) => (
                  <div
                    key={group.day}
                    className="flex flex-col gap-2 max-md:gap-1.5"
                  >
                    <div className="mb-2 flex items-center justify-center">
                      <span className="rounded-full bg-[#EDE4D3] px-3 py-1 text-[10px] font-medium opacity-80 max-md:rounded-lg max-md:bg-white max-md:py-1.5 max-md:text-[11px] max-md:opacity-100 max-md:shadow-sm">
                        {group.label}
                      </span>
                    </div>
                    {group.items.map((message) => (
                      <div
                        key={message.id}
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap max-md:max-w-[82%] max-md:px-2.5 max-md:py-1.5 max-md:shadow-sm sm:max-w-[75%] ${
                          message.direction === 'outbound'
                            ? 'self-end rounded-br-md bg-[#3E5A3F] text-white max-md:rounded-br-[4px]'
                            : 'self-start rounded-bl-md bg-[#EDE4D3] text-[#0B0F0D] max-md:rounded-bl-[4px] max-md:bg-white'
                        }`}
                      >
                        {message.body ?? `[${message.messageType}]`}
                        <span
                          className={`mt-1 block text-[10px] opacity-70 ${message.direction === 'outbound' ? 'text-right' : ''}`}
                        >
                          {new Date(message.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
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
              style={{ borderColor: '#EDE4D3' }}
            >
              {demo ? (
                <div className="flex items-center gap-2">
                  <span className="sr-only">{t('demoNote')}</span>
                  <div
                    aria-disabled="true"
                    title={t('demoNote')}
                    className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-full border bg-white px-4 py-2 opacity-80 max-md:shadow-sm"
                    style={{ borderColor: SAND }}
                  >
                    <span className="truncate text-sm opacity-50">
                      Message…
                    </span>
                    <DemoChip />
                  </div>
                  <button
                    type="button"
                    disabled
                    title={t('demoNote')}
                    aria-label={t('send')}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white opacity-50"
                    style={{ background: IG_GRADIENT }}
                  >
                    <Send className="h-5 w-5" aria-hidden />
                  </button>
                </div>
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
  matchType: 'exact' | 'contains' | 'any';
  scope: 'all' | 'media';
  mediaId: string;
  publicReplyText: string;
  privateDmText: string;
  buttonTitle: string;
  buttonUrl: string;
  isActive: boolean;
}

const emptyForm: RuleFormState = {
  id: null,
  name: '',
  keyword: '',
  matchType: 'exact',
  scope: 'all',
  mediaId: '',
  publicReplyText: '',
  privateDmText: '',
  buttonTitle: '',
  buttonUrl: '',
  isActive: true,
};

function formFromRule(rule: IgCommentRule): RuleFormState {
  return {
    id: rule.id,
    name: rule.name,
    keyword: rule.keyword,
    matchType: rule.matchType,
    scope: rule.mediaId ? 'media' : 'all',
    mediaId: rule.mediaId ?? '',
    publicReplyText: rule.publicReplyText ?? '',
    privateDmText: rule.privateDmText,
    buttonTitle: rule.buttonTitle ?? '',
    buttonUrl: rule.buttonUrl ?? '',
    isActive: rule.isActive,
  };
}

/** Phone-mock preview of a comment-to-DM rule: comment with the
 * keyword, optional public reply, then the private DM + button.
 * Purely presentational — live-updates from form state. */
function RulePreview({
  keyword,
  anyComment = false,
  publicReplyText,
  privateDmText,
  buttonTitle,
  buttonUrl,
  demo = false,
}: {
  keyword: string;
  anyComment?: boolean;
  publicReplyText: string;
  privateDmText: string;
  buttonTitle: string;
  buttonUrl: string;
  demo?: boolean;
}) {
  const t = useTranslations('Instagram');
  const shownKeyword = anyComment
    ? 'Nice reel! 🔥'
    : keyword.split(',')[0]?.trim() || 'KEYWORD';
  return (
    <div className="mx-auto w-full max-w-[19rem] min-w-0">
      <div className="mb-2 flex items-center justify-center gap-2">
        <p
          className="text-xs font-semibold tracking-wide uppercase"
          style={{ color: PINE }}
        >
          {t('previewTitle')}
        </p>
        {demo && <DemoChip />}
      </div>
      <div
        className="overflow-hidden rounded-[2rem] border-2 bg-white shadow-lg"
        style={{ borderColor: FOREST }}
      >
        <div className="flex justify-center pt-2" aria-hidden>
          <span
            className="h-1.5 w-16 rounded-full"
            style={{ background: '#EDE4D3' }}
          />
        </div>
        <div className="space-y-3 px-3.5 pt-3 pb-4">
          <div>
            <p className="mb-1.5 text-[10px] font-bold tracking-wider uppercase opacity-50">
              {t('previewComment')}
            </p>
            <div className="flex items-start gap-2">
              <IgAvatar label="G" innerClass="h-7 w-7 text-[11px]" />
              <div className="min-w-0 flex-1 rounded-2xl rounded-bl-md bg-[#EDE4D3] px-3 py-2">
                <p className="text-[11px] font-semibold opacity-60">@guest</p>
                <p className="text-sm font-bold break-words text-[#0B0F0D]">
                  {shownKeyword}
                </p>
              </div>
            </div>
            {publicReplyText.trim() && (
              <div className="mt-2 ml-9 flex items-start gap-2">
                <IgAvatar label="Y" innerClass="h-7 w-7 text-[11px]" />
                <div
                  className="min-w-0 flex-1 rounded-2xl rounded-bl-md border px-3 py-2"
                  style={{ borderColor: '#EDE4D3' }}
                >
                  <p className="text-[11px] font-semibold opacity-60">
                    {t('publicReply')}
                  </p>
                  <p className="text-sm break-words whitespace-pre-wrap text-[#0B0F0D]">
                    {publicReplyText.trim()}
                  </p>
                </div>
              </div>
            )}
          </div>
          <div
            className="flex items-center gap-2 text-[10px] font-bold tracking-wider uppercase opacity-50"
            aria-hidden
          >
            <span className="h-px flex-1 bg-[#EDE4D3]" />
            DM
            <span className="h-px flex-1 bg-[#EDE4D3]" />
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <div
              className="max-w-[92%] min-w-0 rounded-2xl rounded-br-md px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap text-white shadow-sm"
              style={{ background: IG_GRADIENT }}
            >
              {privateDmText.trim() || `${t('privateDm')}…`}
            </div>
            {(buttonTitle.trim() || buttonUrl.trim()) && (
              <span
                title={buttonUrl.trim() || undefined}
                className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border bg-white px-3.5 py-1.5 text-sm font-semibold break-words"
                style={{ borderColor: SAND, color: PINE }}
              >
                <span className="min-w-0 break-words">
                  {buttonTitle.trim() || t('buttonTitle')}
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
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
  const t = useTranslations('Instagram');
  const router = useRouter();
  const [form, setForm] = useState<RuleFormState | null>(null);
  // Which rule's phone preview is expanded; null = default (demo /
  // read-only rules show theirs, live rules stay collapsed).
  const [previewRuleId, setPreviewRuleId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = canManage && !readOnly;

  const errorMessage = (code: string | undefined): string => {
    switch (code) {
      case 'keyword_required':
        return t('errorKeywordRequired');
      case 'keyword_invalid':
        return t('errorKeywordInvalid');
      case 'keyword_too_many':
        return t('errorKeywordTooMany');
      case 'dm_required':
        return t('errorDmRequired');
      case 'button_pair_required':
        return t('errorButtonPair');
      case 'button_url_invalid':
        return t('errorButtonUrl');
      case 'media_id_invalid':
        return t('errorMediaId');
      case 'setup_table':
        return t('errorSetupTable');
      default:
        return t('ruleError');
    }
  };

  const save = async () => {
    if (!form || busy) return;
    setBusy(true);
    setError(null);
    const payload = {
      id: form.id ?? undefined,
      name: form.name.trim() || undefined,
      keyword: form.matchType === 'any' ? '' : form.keyword.trim(),
      matchType: form.matchType,
      mediaId: form.scope === 'media' ? form.mediaId.trim() : null,
      publicReplyText: form.publicReplyText.trim() || null,
      privateDmText: form.privateDmText.trim(),
      buttonTitle: form.buttonTitle.trim() || null,
      buttonUrl: form.buttonUrl.trim() || null,
      isActive: form.isActive,
    };
    try {
      const res = await fetch('/api/instagram/rules', {
        method: form.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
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
      setError(t('ruleError'));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (rule: IgCommentRule) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/instagram/rules', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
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
    } catch {
      setError(t('ruleError'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (rule: IgCommentRule) => {
    if (!window.confirm(t('deleteConfirm'))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/instagram/rules', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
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
    } catch {
      setError(t('ruleError'));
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
            {t('rulesTitle')}
          </h2>
          <p className="mt-1 text-sm opacity-70">{t('rulesSubtitle')}</p>
        </div>
        {editable && !form && (
          <button
            type="button"
            onClick={() => setForm(emptyForm)}
            className={`${buttonClass} max-md:w-full`}
            style={{ background: PINE }}
          >
            {t('newRule')}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {rules.length === 0 && !form ? (
        <p className="mt-4 text-sm opacity-70">{t('noRules')}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {rules.map((rule) => {
            const previewOpen =
              previewRuleId !== null ? previewRuleId === rule.id : readOnly;
            const disabledTitle = readOnly ? t('demoNote') : undefined;
            const actionClass =
              'inline-flex min-h-11 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50';
            return (
              <li
                key={rule.id}
                className="rounded-2xl border p-4"
                style={{ borderColor: '#EDE4D3', background: '#FFFAF0' }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2.5 py-1 text-xs font-bold tracking-wide text-white uppercase"
                    style={{
                      background: rule.isActive ? IG_GRADIENT : '#8CA98C',
                    }}
                  >
                    {rule.matchType === 'any' ? t('matchAny') : rule.keyword}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#0B0F0D]">
                    {rule.name}
                  </span>
                  {readOnly && <DemoChip />}
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
                    style={{
                      background: rule.isActive ? '#E3EBDD' : '#EDE4D3',
                      color: FOREST,
                    }}
                  >
                    <span
                      aria-hidden
                      className="h-2 w-2 rounded-full"
                      style={{ background: rule.isActive ? PINE : '#8CA98C' }}
                    />
                    {rule.isActive ? t('active') : t('inactive')}
                  </span>
                  <span className="text-xs break-words opacity-70 max-md:w-full">
                    {rule.matchType === 'any'
                      ? t('matchAny')
                      : rule.matchType === 'exact'
                        ? t('matchExact')
                        : t('matchContains')}{' '}
                    ·{' '}
                    {rule.mediaId
                      ? `${t('mediaId')} ${rule.mediaId}`
                      : t('scopeAll')}
                  </span>
                </div>
                <p className="mt-2 text-sm break-words whitespace-pre-wrap opacity-80">
                  {rule.privateDmText}
                </p>
                {rule.publicReplyText && (
                  <p className="mt-1 text-sm break-words opacity-60">
                    {t('publicReply')}: {rule.publicReplyText}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-expanded={previewOpen}
                    onClick={() =>
                      setPreviewRuleId(previewOpen ? '__none__' : rule.id)
                    }
                    className={actionClass}
                    style={{ borderColor: SAND, color: FOREST }}
                  >
                    {t('previewTitle')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !editable}
                    title={disabledTitle}
                    onClick={() => setForm(formFromRule(rule))}
                    className={actionClass}
                    style={{ borderColor: SAND, color: FOREST }}
                  >
                    {t('editRule')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !editable}
                    title={disabledTitle}
                    onClick={() => void toggle(rule)}
                    aria-pressed={rule.isActive}
                    className={actionClass}
                    style={{ borderColor: SAND, color: FOREST }}
                  >
                    {rule.isActive ? t('disableRule') : t('enableRule')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !editable}
                    title={disabledTitle}
                    onClick={() => void remove(rule)}
                    className={`${actionClass} text-red-700`}
                    style={{ borderColor: SAND }}
                  >
                    {t('deleteRule')}
                  </button>
                </div>
                {previewOpen && (
                  <div className="mt-4">
                    <RulePreview
                      keyword={rule.keyword}
                      anyComment={rule.matchType === 'any'}
                      publicReplyText={rule.publicReplyText ?? ''}
                      privateDmText={rule.privateDmText}
                      buttonTitle={rule.buttonTitle ?? ''}
                      buttonUrl={rule.buttonUrl ?? ''}
                      demo={readOnly}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {form && editable && (
        <form
          className="mt-5 rounded-2xl border p-4"
          style={{ borderColor: SAND }}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="grid min-w-0 content-start gap-4 sm:grid-cols-2">
              <fieldset className="sm:col-span-2">
                <legend className={labelClass}>{t('trigger')}</legend>
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      {
                        value: 'any',
                        title: t('triggerAny'),
                        hint: t('triggerAnyHint'),
                      },
                      {
                        value: 'keywords',
                        title: t('triggerKeywords'),
                        hint: t('triggerKeywordsHint'),
                      },
                    ] as const
                  ).map((option) => {
                    const selected =
                      option.value === 'any'
                        ? form.matchType === 'any'
                        : form.matchType !== 'any';
                    return (
                      <label
                        key={option.value}
                        className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border p-3"
                        style={{
                          borderColor: selected ? PINE : SAND,
                          background: selected ? '#E3EBDD' : '#FFFFFF',
                        }}
                      >
                        <input
                          type="radio"
                          name="rule-trigger"
                          checked={selected}
                          onChange={() =>
                            setForm({
                              ...form,
                              matchType:
                                option.value === 'any' ? 'any' : 'contains',
                            })
                          }
                          className="mt-0.5 h-5 w-5 shrink-0 accent-[#3E5A3F]"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-[#0B0F0D]">
                            {option.title}
                          </span>
                          <span className="mt-0.5 block text-xs opacity-70">
                            {option.hint}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              {form.matchType !== 'any' &&
                field(
                  t('keyword'),
                  <input
                    value={form.keyword}
                    onChange={(e) =>
                      setForm({ ...form, keyword: e.target.value })
                    }
                    className={inputClass}
                    style={{ borderColor: SAND }}
                    maxLength={658}
                    required
                  />,
                  t('keywordHint')
                )}
              {form.matchType !== 'any' &&
                field(
                  t('matchType'),
                  <select
                    value={form.matchType}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        matchType: e.target.value as 'exact' | 'contains',
                      })
                    }
                    className={inputClass}
                    style={{ borderColor: SAND }}
                  >
                    <option value="exact">{t('matchExact')}</option>
                    <option value="contains">{t('matchContains')}</option>
                  </select>
                )}
              {field(
                t('ruleName'),
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass}
                  style={{ borderColor: SAND }}
                  maxLength={80}
                />
              )}
              {field(
                t('scope'),
                <select
                  value={form.scope}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      scope: e.target.value as 'all' | 'media',
                    })
                  }
                  className={inputClass}
                  style={{ borderColor: SAND }}
                >
                  <option value="all">{t('scopeAll')}</option>
                  <option value="media">{t('scopeMedia')}</option>
                </select>
              )}
              {form.scope === 'media' &&
                field(
                  t('mediaId'),
                  <input
                    value={form.mediaId}
                    onChange={(e) =>
                      setForm({ ...form, mediaId: e.target.value })
                    }
                    className={inputClass}
                    style={{ borderColor: SAND }}
                    inputMode="numeric"
                    required
                  />,
                  t('mediaIdHint')
                )}
              <div className="sm:col-span-2">
                {field(
                  t('privateDm'),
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
                  t('privateDmHint')
                )}
              </div>
              <div className="sm:col-span-2">
                {field(
                  t('publicReply'),
                  <input
                    value={form.publicReplyText}
                    onChange={(e) =>
                      setForm({ ...form, publicReplyText: e.target.value })
                    }
                    className={inputClass}
                    style={{ borderColor: SAND }}
                    maxLength={300}
                  />,
                  t('publicReplyHint')
                )}
              </div>
              {field(
                t('buttonTitle'),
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
                t('buttonUrl'),
                <input
                  value={form.buttonUrl}
                  onChange={(e) =>
                    setForm({ ...form, buttonUrl: e.target.value })
                  }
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
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.checked })
                  }
                  className="h-5 w-5 shrink-0 accent-[#3E5A3F]"
                />
                {t('active')}
              </label>
            </div>
            <div className="min-w-0 lg:sticky lg:top-4">
              <RulePreview
                keyword={form.keyword}
                anyComment={form.matchType === 'any'}
                publicReplyText={form.publicReplyText}
                privateDmText={form.privateDmText}
                buttonTitle={form.buttonTitle}
                buttonUrl={form.buttonUrl}
              />
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2 sm:justify-end">
            <button
              type="button"
              onClick={() => setForm(null)}
              className="inline-flex min-h-11 touch-manipulation items-center rounded-full border px-4 py-2 text-sm font-semibold"
              style={{ borderColor: SAND, color: FOREST }}
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={buttonClass}
              style={{ background: PINE }}
            >
              {busy ? t('saving') : t('save')}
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
  const t = useTranslations('Instagram');
  return (
    <section
      className="rounded-2xl border bg-white p-4 sm:p-5"
      style={{ borderColor: SAND }}
    >
      <h2 className="text-base font-semibold" style={{ color: FOREST }}>
        {t('logTitle')}
      </h2>
      {events.length === 0 ? (
        <div className="flex flex-col items-center px-4 py-10 text-center sm:py-14">
          <span
            aria-hidden
            className="inline-flex rounded-full p-[2.5px] shadow-sm"
            style={{ background: IG_GRADIENT }}
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-[#FFFAF0]">
              <Zap className="h-7 w-7" style={{ color: '#EE2A7B' }} />
            </span>
          </span>
          <p className="mt-4 text-base font-semibold" style={{ color: FOREST }}>
            {t('logEmptyTitle')}
          </p>
          <p className="mt-1.5 max-w-sm text-sm leading-relaxed opacity-70">
            {t('logEmptyBody')}
          </p>
        </div>
      ) : (
        <ul
          className="mt-3 flex flex-col divide-y"
          style={{ borderColor: '#EDE4D3' }}
        >
          {events.map((event) => (
            <li
              key={event.id}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:items-start"
            >
              <span
                className="rounded-full px-2.5 py-1 text-xs font-semibold text-white"
                style={{
                  background:
                    event.status === 'sent'
                      ? PINE
                      : event.status === 'failed'
                        ? '#B3261E'
                        : '#8CA98C',
                }}
              >
                {t(`eventStatus_${event.status}` as never)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm max-md:order-3 max-md:col-span-2 max-md:break-words max-md:whitespace-normal">
                {event.commenterUsername
                  ? `${t('commentBy', { username: event.commenterUsername })} · `
                  : ''}
                {event.commentText ?? ''}
                {event.error ? ` · ${event.error}` : ''}
              </span>
              <span className="text-xs whitespace-nowrap opacity-60 max-md:justify-self-end">
                {new Date(event.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
