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
import { usePathname, useRouter } from 'next/navigation';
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
import { collectScreenContext, screenSummary } from '@/lib/help/screen-context';
import { diagnoseError } from '@/lib/help/health';
import {
  parseHelpCommand, describeAction, CONFIRM_REQUIRED, type HelpAction,
} from '@/lib/help/actions';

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
  /** Pending action awaiting Confirm/Cancel. */
  pendingAction?: HelpAction;
  actionDone?: boolean;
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
      'Hi! I can see your screen and act too — ask anything, or say: Open Instagram · Search contact Rahul · Create contact Rahul 9876543210 · What is on my screen?',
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
      'Hi! Main aapki screen dekh sakta hoon aur kaam bhi kar sakta hoon — kuch bhi poochho, ya bolo: Instagram kholo · Search contact Rahul · Screen par kya hai?',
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
  const router = useRouter();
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
            screen: collectScreenContext(pathname ?? '/dashboard', plan),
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
    [lang, patch, pathname, plan]
  );


  /** Execute a Duke action. Confirm-required ones only reach here after Confirm tap. */
  const runAction = useCallback(
    async (a: HelpAction, qLang: HelpLang): Promise<string> => {
      const h = qLang === 'hinglish';
      const supabase = createClient();
      try {
        if (a.type === 'navigate') {
          router.push(a.path);
          return describeAction(a, qLang);
        }
        if (a.type === 'screen_status') {
          const ctx = collectScreenContext(pathname ?? '/dashboard', plan);
          const sum = screenSummary(ctx, qLang);
          const head = h
            ? `Aap ${ctx.page} par ho (Plan ${plan}).`
            : `You are on ${ctx.page} (Plan ${plan}).`;
          const acts = ctx.actions.length
            ? (h ? `\nScreen par options: ${ctx.actions.slice(0, 8).join(' · ')}`
                 : `\nOn-screen options: ${ctx.actions.slice(0, 8).join(' · ')}`)
            : '';
          return [head, sum, acts].filter(Boolean).join('\n') +
            (ctx.errors.length
              ? (h ? '\nIs error ke baare mein poochho, main fix bataunga ya ticket bana dunga.'
                   : '\nAsk me about this error and I will guide the fix or ticket it.')
              : '');
        }
        if (a.type === 'search_contacts') {
          const { data, error } = await supabase.from('contacts')
            .select('name, phone, company')
            .or(`name.ilike.%${a.query}%,phone.ilike.%${a.query}%`)
            .limit(5);
          if (error) throw error;
          if (!data?.length) return h ? `"${a.query}" naam/number ka koi contact nahi mila.` : `No contact found for "${a.query}".`;
          return (h ? 'Mil gaya:\n' : 'Found:\n') + data.map((c) =>
            `• ${c.name ?? '—'} · ${c.phone}${c.company ? ` · ${c.company}` : ''}`).join('\n');
        }
        const { data: { session } } = await supabase.auth.getSession();
        const userId = session?.user?.id;
        if (!userId || !accountId) return h ? 'Pehle login/account check karo, phir try karo.' : 'Please check login/account, then retry.';
        if (a.type === 'create_contact') {
          const { error } = await supabase.from('contacts').insert({
            user_id: userId, account_id: accountId, name: a.name, phone: a.phone,
          });
          if (error) throw error;
          return h ? `Ho gaya — contact ${a.name} (${a.phone}) ban gaya.` : `Done — contact ${a.name} (${a.phone}) created.`;
        }
        if (a.type === 'create_deal') {
          const { data: pipes } = await supabase.from('pipelines').select('id').limit(1);
          const pipelineId = pipes?.[0]?.id;
          if (!pipelineId) return h ? 'Pehle Pipelines mein ek pipeline banao, phir deal banegi.' : 'Create a pipeline first, then I can add the deal.';
          const { data: stages } = await supabase.from('pipeline_stages')
            .select('id').eq('pipeline_id', pipelineId).order('position').limit(1);
          const { data: contacts } = await supabase.from('contacts').select('id').limit(1);
          if (!stages?.[0]?.id || !contacts?.[0]?.id)
            return h ? 'Deal ke liye pipeline stage aur ek contact chahiye — Pipelines khol kar batao kis contact ki deal hai.' : 'A deal needs a stage and a contact — open Pipelines and tell me whose deal this is.';
          const { error } = await supabase.from('deals').insert({
            user_id: userId, account_id: accountId, title: a.title,
            value: a.value, currency: 'INR', contact_id: contacts[0].id,
            pipeline_id: pipelineId, stage_id: stages[0].id, status: 'open',
          });
          if (error) throw error;
          return h ? `Ho gaya — deal "${a.title}" ban gayi. Pipelines mein contact check kar lena.` : `Done — deal "${a.title}" created. Please verify its contact in Pipelines.`;
        }
        if (a.type === 'create_broadcast_draft') {
          const { error } = await supabase.from('broadcasts').insert({
            user_id: userId, account_id: accountId, name: a.name,
            template_name: '', template_language: 'en_US',
            template_variables: {}, audience_filter: { type: 'all', tagIds: [] },
            status: 'draft', total_recipients: 0, sent_count: 0,
            delivered_count: 0, read_count: 0, replied_count: 0, failed_count: 0,
          });
          if (error) throw error;
          return h ? `Broadcast draft "${a.name}" ban gaya — kuch bheja nahi. Broadcasts mein template/audience set karke khud send karna.` : `Broadcast draft "${a.name}" created — nothing sent. Set template/audience in Broadcasts and send it yourself.`;
        }
        if (a.type === 'create_automation_draft') {
          const res = await fetch('/api/automations', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: a.name, trigger_type: 'keyword_match', trigger_config: {}, is_active: false }),
          });
          if (!res.ok) throw new Error(`automation ${res.status}`);
          return h ? `Automation draft "${a.name}" ban gaya (band/inactive hai). Automations mein steps set karke on karna.` : `Automation draft "${a.name}" created (inactive). Add steps in Automations, then turn it on.`;
        }
        if (a.type === 'assign_conversation' || a.type === 'resolve_conversation') {
          const convId = new URLSearchParams(window.location.search).get('c');
          if (!convId) return h ? 'Pehle WhatsApp Inbox mein wo chat kholo, phir bolo.' : 'Open that chat in WhatsApp Inbox first, then ask me.';
          if (a.type === 'resolve_conversation') {
            const { error } = await supabase.from('conversations')
              .update({ status: 'resolved' }).eq('id', convId);
            if (error) throw error;
            return h ? 'Ho gaya — chat resolved mark ho gayi.' : 'Done — chat marked resolved.';
          }
          let agentId = userId;
          if (!/^(me|mujhe|main|myself)$/i.test(a.assignee)) {
            const { data: profs } = await supabase.from('profiles')
              .select('id, full_name').ilike('full_name', `%${a.assignee}%`).limit(1);
            if (!profs?.[0]?.id) return h ? `"${a.assignee}" naam ka teammate nahi mila.` : `No teammate named "${a.assignee}" found.`;
            agentId = profs[0].id;
          }
          const { error } = await supabase.from('conversations')
            .update({ assigned_agent_id: agentId }).eq('id', convId);
          if (error) throw error;
          return h ? `Ho gaya — chat ${a.assignee} ko assign ho gayi.` : `Done — chat assigned to ${a.assignee}.`;
        }
        if (a.type === 'health_check' || a.type === 'fix_issue') {
          const ctx = collectScreenContext(pathname ?? '/dashboard', plan);
          const parts: string[] = [];
          if (a.type === 'fix_issue' && ctx.errors.length) {
            const d = diagnoseError(ctx.errors[0], qLang);
            parts.push((h ? `Screen error: "${ctx.errors[0]}"` : `Screen error: "${ctx.errors[0]}"`) +
              (d ? `\n${d.cause}\n→ ${d.solution}` : ''));
          }
          try {
            const res = await fetch(`/api/help/health?lang=${qLang}${a.type === 'health_check' && a.scope ? `&scope=${a.scope}` : ''}`);
            if (!res.ok) throw new Error(`health ${res.status}`);
            const data = (await res.json()) as { report?: string };
            if (data.report) parts.push(data.report);
          } catch {
            parts.push(h ? 'Live system check abhi nahi ho paaya — screen summary: ' + (screenSummary(ctx, qLang) || ctx.page)
                         : 'Live system check could not run just now — screen summary: ' + (screenSummary(ctx, qLang) || ctx.page));
          }
          if (a.type === 'fix_issue' && !ctx.errors.length)
            parts.push(h ? 'Screen par koi error nahi dikha. Upar wale ⚠️/⛔ items hi fix karne wale hain — bolo "ticket banao" to main team ko bhej dunga.'
                         : 'No error visible on screen. The ⚠️/⛔ items above are what to fix — say "ticket banao" and I will escalate to the team.');
          return parts.filter(Boolean).join('\n\n');
        }
        if (a.type === 'create_ticket') {
          const ctx = collectScreenContext(pathname ?? '/dashboard', plan);
          const res = await fetch('/api/help/tickets', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: ctx.errors[0] ? `Screen error: ${ctx.errors[0]}` : 'User asked Duke to create a support ticket', plan, lang: qLang, screen: ctx }),
          });
          if (!res.ok) throw new Error(`ticket ${res.status}`);
          return h ? 'Ho gaya — support ticket ban gaya, ZenTechDev team screen error ke saath dekh legi.' : 'Done — support ticket created; the ZenTechDev team will pick it up with the screen error attached.';
        }
        if (a.type === 'send_message') {
          const convId = new URLSearchParams(window.location.search).get('c');
          if (!convId) return h ? 'Pehle WhatsApp Inbox mein wo chat kholo jisme bhejna hai, phir bolo.' : 'Open the chat in WhatsApp Inbox first, then tell me to send.';
          const res = await fetch('/api/whatsapp/send', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ conversation_id: convId, message_type: 'text', content_text: a.text }),
          });
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) return h ? `Message nahi gaya (${data.error ?? res.status}). Screen par wajah dekho — "full check karo" bolo to main diagnose kar dunga.` : `Message not sent (${data.error ?? res.status}). Say "full check" and I will diagnose why.`;
          return h ? 'Ho gaya — message bhej diya.' : 'Done — message sent.';
        }
        if (a.type === 'delete_contact') {
          const { data: found } = await supabase.from('contacts')
            .select('id, name, phone').or(`name.ilike.%${a.query}%,phone.ilike.%${a.query}%`).limit(2);
          if (!found?.length) return h ? `"${a.query}" contact nahi mila, kuch delete nahi kiya.` : `No contact "${a.query}" found — nothing deleted.`;
          if (found.length > 1) return h ? 'Ek se zyada contact mile — exact naam/number bolo, main guess karke delete nahi karunga.' : 'More than one contact matched — give the exact name/number; I will not guess-delete.';
          const { error } = await supabase.from('contacts').delete().eq('id', found[0].id);
          if (error) throw error;
          return h ? `Ho gaya — contact ${found[0].name} delete ho gaya.` : `Done — contact ${found[0].name} deleted.`;
        }
        if (a.type === 'mark_notifications_read') {
          const { error } = await supabase.from('notifications')
            .update({ is_read: true }).eq('account_id', accountId).eq('is_read', false);
          if (error) throw error;
          return h ? 'Ho gaya — saari notifications read mark ho gayi.' : 'Done — all notifications marked read.';
        }
        return h ? 'Ye command samajh nahi aaya.' : 'I did not understand that command.';
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'error';
        return h
          ? `Ye nahi ho paaya (${msg}). Screen par error dekho, ya Not solved se ticket bana do.`
          : `That did not work (${msg}). Check the on-screen error, or ticket it via Not solved.`;
      }
    },
    [accountId, pathname, plan, router]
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
      // Action commands run locally (confirm first where required).
      const cmd = parseHelpCommand(question);
      if (cmd) {
        if (CONFIRM_REQUIRED.has(cmd.type)) {
          setMessages((ms) => [...ms, {
            id: nextId++, role: 'assistant',
            text: describeAction(cmd, qLang), pendingAction: cmd,
          }]);
          return;
        }
        setBusy(true);
        const result = await runAction(cmd, qLang);
        setBusy(false);
        setMessages((ms) => [...ms, {
          id: nextId++, role: 'assistant', text: result,
          question, askSolved: true, ticketState: 'idle',
        }]);
        return;
      }
      setBusy(true);
      let answer: string;
      let escalate = false;
      try {
        const res = await fetch('/api/help/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: question, plan, lang: qLang, screen: collectScreenContext(pathname ?? '/dashboard', plan) }),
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
        const local = answerHelp(question, { plan, lang: qLang, screen: collectScreenContext(pathname ?? '/dashboard', plan) });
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
    [busy, langMode, pathname, plan, runAction]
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
          data-duke-ignore="true"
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

                  {m.pendingAction && !m.actionDone && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button"
                        onClick={async () => {
                          patch(m.id, { actionDone: true });
                          setBusy(true);
                          const result = await runAction(m.pendingAction!, lang);
                          setBusy(false);
                          setMessages((ms) => [...ms, { id: nextId++, role: 'assistant', text: result, askSolved: true, ticketState: 'idle' }]);
                        }}
                        className="bg-primary text-primary-foreground touch-manipulation rounded-full px-3 py-1.5 text-xs font-semibold active:scale-95">
                        {lang === 'hinglish' ? 'Haan, kar do' : 'Confirm'}
                      </button>
                      <button type="button"
                        onClick={() => patch(m.id, { actionDone: true, text: lang === 'hinglish' ? 'Theek hai, nahi kiya.' : 'Okay, cancelled.' })}
                        className="border-border bg-card text-foreground touch-manipulation rounded-full border px-3 py-1.5 text-xs font-semibold active:scale-95">
                        {lang === 'hinglish' ? 'Nahi' : 'Cancel'}
                      </button>
                    </div>
                  )}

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
