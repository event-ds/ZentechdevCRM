'use client';

/**
 * Floating Duke help chatbot — NO tab/nav item, ever.
 *
 * A small (~56px) Duke character floats on screen. Drag it
 * anywhere (touch/mouse); it snaps to the nearest edge and
 * remembers its position. Tapping it opens the chat panel.
 *
 * Flow (product rule): AI answers FIRST (Muse brain via
 * /api/help/chat, local knowledge fallback). After each answer
 * the user is asked "Solved? Yes / No". Only "No", a
 * low-confidence answer, or "Talk to team" AFTER an AI attempt
 * creates a support ticket for the ZenTechDev support team in
 * Muse (POST /api/help/tickets) — with a WhatsApp fallback link
 * on the escalation card. Never routed to the team first.
 *
 * Coordinator: mount <HelpChatbot /> once in the dashboard shell
 * (inside AuthProvider). It renders its own fixed-position UI.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Loader2, Send, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { normalizePlanTier, type PlanTier } from '@/lib/plan-gate';
import { DUKE_AVATAR_SRC } from './duke-avatar-data';
import {
  answerHelp,
  detectLang,
  escalationUrl,
  HELP_SUGGESTIONS,
  type HelpLang,
} from '@/lib/help/knowledge';

type LangMode = 'auto' | HelpLang;

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant' | 'system';
  text: string;
  /** Assistant message awaiting Solved? Yes/No. */
  askSolved?: boolean;
  solved?: boolean;
  /** Question this assistant answer belongs to (for tickets). */
  question?: string;
  escalate?: boolean;
  ticketState?: 'idle' | 'creating' | 'created' | 'failed';
  ticketId?: string;
}

const COPY = {
  en: {
    subtitle: 'Ask anything about your CRM',
    placeholder: 'Type your question…',
    solvedQ: 'Solved?',
    yes: 'Yes, solved',
    no: 'Not solved',
    thanks: 'Great — glad that helped! Ask me anything else anytime.',
    talkToTeam: 'Talk to team',
    creating: 'Creating support ticket…',
    ticketCreated:
      'Support ticket created — the ZenTechDev support team in Muse has your question and will take it from here.',
    ticketFailed:
      'I could not create the ticket just now. Please use the WhatsApp fallback below so the team still gets your question.',
    whatsappFallback: 'WhatsApp fallback',
    greeting:
      'Hi! Ask me how anything in the CRM works — WhatsApp, Instagram, booking, Studio OS — in English or Hinglish.',
  },
  hinglish: {
    subtitle: 'CRM ke baare mein kuch bhi poochho',
    placeholder: 'Apna sawaal likho…',
    solvedQ: 'Solve ho gaya?',
    yes: 'Haan, solve ho gaya',
    no: 'Solve nahi hua',
    thanks:
      'Badhiya — khushi hui kaam aaya! Aur kuch poochna ho to kabhi bhi pooch lo.',
    talkToTeam: 'Team se baat karo',
    creating: 'Support ticket ban raha hai…',
    ticketCreated:
      'Support ticket ban gaya — Muse mein ZenTechDev support team ko aapka sawaal mil gaya hai, wahan se wo sambhal lenge.',
    ticketFailed:
      'Abhi ticket nahi ban paaya. Neeche WhatsApp fallback use kar lo taaki team ko aapka sawaal phir bhi mil jaaye.',
    whatsappFallback: 'WhatsApp fallback',
    greeting:
      'Hi! CRM mein kuch bhi kaise kaam karta hai poochho — WhatsApp, Instagram, booking, Studio OS — English ya Hinglish mein.',
  },
} as const;

const DUKE_SRC = DUKE_AVATAR_SRC;
const DUKE_W = 56;
const DUKE_H = 72;
const POS_KEY = 'ztd-duke-assistant-pos';

function DukeAvatar({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={DUKE_SRC} alt="" aria-hidden="true" draggable={false} className={className} />
  );
}

let nextId = 1;

export function HelpChatbot() {
  const { accountId } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<PlanTier>(1);
  const [langMode, setLangMode] = useState<LangMode>('auto');
  const [lang, setLang] = useState<HelpLang>('en');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ dx: number; dy: number; moved: boolean; sx: number; sy: number } | null>(null);
  const suppressClickRef = useRef(false);

  const t = COPY[lang];

  // Plan-aware: read accounts.plan_tier (default Plan 1).
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await createClient()
          .from('accounts')
          .select('plan_tier')
          .eq('id', accountId)
          .maybeSingle();
        if (!cancelled) setPlan(normalizePlanTier(data?.plan_tier));
      } catch {
        /* keep Plan 1 default */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  useEffect(() => {
    if (open && messages.length === 0) {
      setMessages([
        { id: nextId++, role: 'assistant', text: COPY[lang].greeting },
      ]);
    }
    if (open) inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, busy, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const patch = useCallback((id: number, p: Partial<ChatMessage>) => {
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, ...p } : m)));
  }, []);

  /** Escalation: only after an AI attempt (Not solved / unsure). */
  const createTicket = useCallback(
    async (msg: ChatMessage) => {
      if (
        !msg.question ||
        msg.ticketState === 'creating' ||
        msg.ticketState === 'created'
      )
        return;
      patch(msg.id, { ticketState: 'creating', askSolved: false });
      try {
        const res = await fetch('/api/help/tickets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: msg.question,
            plan,
            lang,
            ai_answer: msg.text,
          }),
        });
        if (!res.ok) throw new Error(`ticket ${res.status}`);
        const data = (await res.json().catch(() => ({}))) as {
          id?: string;
          ticket_id?: string;
          ticket?: { id?: string };
        };
        patch(msg.id, {
          ticketState: 'created',
          ticketId: data.ticket_id ?? data.id ?? data.ticket?.id,
        });
      } catch {
        patch(msg.id, { ticketState: 'failed' });
      }
    },
    [lang, patch, plan]
  );

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim();
      if (!question || busy) return;
      const qLang = langMode === 'auto' ? detectLang(question) : langMode;
      setLang(qLang);
      setInput('');
      setMessages((ms) => [
        ...ms.map((m) => ({ ...m, askSolved: false })),
        { id: nextId++, role: 'user', text: question },
      ]);
      setBusy(true);
      let answer: string;
      let escalate = false;
      try {
        const res = await fetch('/api/help/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: question, plan, lang: qLang }),
        });
        if (!res.ok) throw new Error(`help ${res.status}`);
        const data = (await res.json()) as {
          answer?: string;
          escalate?: boolean;
          plan?: number;
        };
        if (!data.answer) throw new Error('empty answer');
        answer = data.answer;
        escalate = Boolean(data.escalate);
        if (data.plan) setPlan(normalizePlanTier(data.plan));
      } catch {
        // Offline/API-down fallback: local knowledge, same flow.
        const local = answerHelp(question, { plan, lang: qLang });
        answer = local.answer;
        escalate = local.escalate;
      }
      setBusy(false);
      setMessages((ms) => [
        ...ms,
        {
          id: nextId++,
          role: 'assistant',
          text: answer,
          question,
          escalate,
          askSolved: true,
          ticketState: 'idle',
        },
      ]);
    },
    [busy, langMode, plan]
  );


  const clampPos = useCallback((x: number, y: number) => ({
    x: Math.min(Math.max(4, x), Math.max(4, window.innerWidth - DUKE_W - 4)),
    y: Math.min(Math.max(4, y), Math.max(4, window.innerHeight - DUKE_H - 4)),
  }), []);

  // Restore saved position; keep on-screen on resize/rotate.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(POS_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { x?: number; y?: number };
        if (typeof saved.x === 'number' && typeof saved.y === 'number')
          setPos(clampPos(saved.x, saved.y));
      }
    } catch { /* default corner */ }
    const onResize = () => setPos((p) => (p ? clampPos(p.x, p.y) : p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPos]);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top, moved: false, sx: e.clientX, sy: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    setDragging(true);
    setPos(clampPos(e.clientX - d.dx, e.clientY - d.dy));
  };
  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!d?.moved) return;
    suppressClickRef.current = true;
    const rect = e.currentTarget.getBoundingClientRect();
    const snapped = clampPos(
      rect.left + DUKE_W / 2 < window.innerWidth / 2 ? 8 : window.innerWidth - DUKE_W - 8,
      rect.top
    );
    setPos(snapped);
    try { localStorage.setItem(POS_KEY, JSON.stringify(snapped)); } catch { /* private mode */ }
  };

  // Default corner: above mobile bottom nav (min-h-14 + safe-area); higher on
  // /inbox so the composer/send CTA is never covered. Desktop:
  // plain bottom-right. No nav/tab item is added anywhere.
  const onInbox = pathname?.startsWith('/inbox');
  const bubbleBottom = onInbox
    ? 'bottom-[calc(env(safe-area-inset-bottom)+10.5rem)] lg:bottom-24'
    : 'bottom-[calc(env(safe-area-inset-bottom)+5rem)] lg:bottom-6';
  const panelBottom = onInbox
    ? 'bottom-[calc(env(safe-area-inset-bottom)+14.5rem)] lg:bottom-40'
    : 'bottom-[calc(env(safe-area-inset-bottom)+9rem)] lg:bottom-24';

  return (
    <>
      {/* Small floating Duke character: drag anywhere, tap to chat. No label. */}
      <button
        type="button"
        onClick={() => {
          if (suppressClickRef.current) { suppressClickRef.current = false; return; }
          setOpen((v) => !v);
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        aria-label={open ? 'Close chat' : 'Open chat'}
        aria-expanded={open}
        style={pos ? { left: pos.x, top: pos.y, width: DUKE_W, height: DUKE_H } : { width: DUKE_W, height: DUKE_H }}
        className={cn(
          'fixed z-40 flex touch-none items-center justify-center select-none',
          'drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)]',
          'focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2',
          dragging ? 'cursor-grabbing scale-105' : 'cursor-grab transition-[left,top,transform] duration-200 active:scale-95',
          !pos && cn('right-3 sm:right-5', bubbleBottom)
        )}
      >
        <DukeAvatar className="pointer-events-none h-full w-full object-contain" />
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="Chat"
          className={cn(
            'border-border bg-card fixed inset-x-3 z-40 flex max-h-[min(72dvh,620px)] flex-col overflow-hidden rounded-3xl border shadow-2xl',
            'sm:inset-x-auto sm:right-6 sm:w-[400px]',
            panelBottom
          )}
        >
          {/* Header */}
          <header className="border-border flex shrink-0 items-center gap-3 border-b px-4 py-3">
            <DukeAvatar className="h-11 w-9 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
              <p className="text-foreground truncate text-sm font-semibold">
                {t.subtitle} · Plan {plan}
              </p>
            </div>
            <div
              className="bg-muted flex shrink-0 rounded-full p-0.5 text-[11px] font-medium"
              role="group"
              aria-label="Language"
            >
              {(
                [
                  ['auto', 'Auto'],
                  ['en', 'EN'],
                  ['hinglish', 'Hinglish'],
                ] as [LangMode, string][]
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={langMode === mode}
                  onClick={() => {
                    setLangMode(mode);
                    if (mode !== 'auto') setLang(mode);
                  }}
                  className={cn(
                    'touch-manipulation rounded-full px-2 py-1 transition-colors',
                    langMode === mode
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="text-muted-foreground hover:bg-muted shrink-0 touch-manipulation rounded-full p-1.5"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </header>

          {/* Messages */}
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3"
          >
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn(m.role === 'user' && 'flex justify-end')}
              >
                <div
                  className={cn(
                    'max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap',
                    m.role === 'user'
                      ? 'bg-primary text-primary-foreground rounded-br-md'
                      : 'bg-muted text-foreground rounded-bl-md'
                  )}
                >
                  {m.text}

                  {/* AI first → Solved? Yes/No → ticket only if No */}
                  {m.role === 'assistant' && m.askSolved && !m.solved && (
                    <div className="border-border mt-3 border-t pt-2.5">
                      <p className="text-muted-foreground mb-2 text-xs font-medium">
                        {t.solvedQ}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            patch(m.id, { solved: true, askSolved: false });
                            setMessages((ms) => [
                              ...ms,
                              {
                                id: nextId++,
                                role: 'assistant',
                                text: t.thanks,
                              },
                            ]);
                          }}
                          className="bg-primary text-primary-foreground touch-manipulation rounded-full px-3 py-1.5 text-xs font-semibold active:scale-95"
                        >
                          {t.yes}
                        </button>
                        <button
                          type="button"
                          onClick={() => createTicket(m)}
                          className="border-border bg-card text-foreground touch-manipulation rounded-full border px-3 py-1.5 text-xs font-semibold active:scale-95"
                        >
                          {m.escalate ? t.talkToTeam : t.no}
                        </button>
                      </div>
                    </div>
                  )}

                  {m.ticketState === 'creating' && (
                    <p className="text-muted-foreground mt-2 flex items-center gap-1.5 text-xs">
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden
                      />
                      {t.creating}
                    </p>
                  )}
                  {(m.ticketState === 'created' ||
                    m.ticketState === 'failed') && (
                    <div className="border-border bg-card mt-3 rounded-xl border p-3">
                      <p className="text-foreground text-xs leading-relaxed">
                        {m.ticketState === 'created'
                          ? t.ticketCreated
                          : t.ticketFailed}
                        {m.ticketId ? (
                          <span className="text-muted-foreground">
                            {' '}
                            (#{m.ticketId})
                          </span>
                        ) : null}
                      </p>
                      {m.question && (
                        <a
                          href={escalationUrl(m.question, lang)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-2 inline-block text-xs font-semibold underline underline-offset-2"
                        >
                          {t.whatsappFallback} →
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="bg-muted text-muted-foreground flex w-fit items-center gap-2 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                …
              </div>
            )}

            {messages.length <= 1 && !busy && (
              <div className="flex flex-wrap gap-2 pt-1">
                {HELP_SUGGESTIONS[lang].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => ask(s)}
                    className="border-border bg-card text-foreground hover:bg-muted touch-manipulation rounded-full border px-3 py-1.5 text-left text-xs active:scale-95"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Composer (safe-area padded) */}
          <form
            className="border-border flex shrink-0 items-center gap-2 border-t px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.placeholder}
              aria-label={t.placeholder}
              maxLength={1000}
              className="bg-muted text-foreground placeholder:text-muted-foreground min-w-0 flex-1 rounded-full px-4 py-2.5 text-sm outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send question"
              className="bg-primary text-primary-foreground flex h-10 w-10 shrink-0 touch-manipulation items-center justify-center rounded-full transition-opacity disabled:opacity-40"
            >
              <Send className="h-4.5 w-4.5" aria-hidden />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
