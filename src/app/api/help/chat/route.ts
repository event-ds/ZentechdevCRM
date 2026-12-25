import { NextResponse, type NextRequest } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { normalizePlanTier } from '@/lib/plan-gate';
import {
  answerHelp,
  detectLang,
  escalationUrl,
  type HelpLang,
} from '@/lib/help/knowledge';
import { sanitizeScreenContext, type ScreenContext } from '@/lib/help/screen-context';

/**
 * POST /api/help/chat — AI-first help answers for the floating
 * Jerry/Muse chatbot.
 *
 * Body: { message: string, plan?: 1|2|3, lang?: "en"|"hinglish" }
 * The account's real plan_tier is read server-side from
 * `accounts` (default Plan 1); the client-sent plan is only a
 * hint if that read fails.
 *
 * Answer engine: Muse brain ONLY. If env MUSE_BRAIN_URL is set,
 * POST { message, plan, lang } to it and use its answer. If it
 * is unset, errors, times out, or answers empty/unsure, fall
 * back to the local knowledge base (src/lib/help/knowledge.ts).
 * NEVER OpenAI / Anthropic.
 *
 * This route never creates tickets and never routes straight to
 * the team: it returns { answer, escalate, ... } and the UI asks
 * "Solved? Yes/No" — only then does it POST /api/help/tickets.
 */

const MAX_MESSAGE = 1000;
const BRAIN_TIMEOUT_MS = 8000;

interface BrainReply {
  answer?: unknown;
  reply?: unknown;
  text?: unknown;
  confidence?: unknown;
  escalate?: unknown;
}

async function askMuseBrain(
  message: string,
  plan: number,
  lang: HelpLang,
  screen: ScreenContext | null
): Promise<{ answer: string; confidence: number; escalate: boolean } | null> {
  const url = process.env.MUSE_BRAIN_URL;
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, plan, lang, screen, instruction: 'You are Duke, CRM assistant. Answer in user language (English/Hinglish). Use screen context (page, visible errors, counts) when relevant. Never ask for passwords/codes. If unsure, escalate.' }),
      signal: AbortSignal.timeout(BRAIN_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as BrainReply | null;
    if (!data) return null;
    const answer = [data.answer, data.reply, data.text].find(
      (v): v is string => typeof v === 'string' && v.trim().length > 0
    );
    if (!answer) return null;
    const confidence =
      typeof data.confidence === 'number' && Number.isFinite(data.confidence)
        ? Math.min(1, Math.max(0, data.confidence))
        : 0.8;
    return {
      answer: answer.trim(),
      confidence,
      escalate: data.escalate === true || confidence < 0.35,
    };
  } catch {
    return null; // unreachable/timeout → local fallback
  }
}

export async function POST(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole('viewer');
  } catch (err) {
    return toErrorResponse(err);
  }

  let body: { message?: unknown; plan?: unknown; lang?: unknown; screen?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const message =
    typeof body.message === 'string'
      ? body.message.trim().slice(0, MAX_MESSAGE)
      : '';
  if (!message) {
    return NextResponse.json({ error: 'message is required' }, { status: 400 });
  }
  // Answer in the question's language: a clear English question gets
  // English even if the UI toggle sits on Hinglish (and vice versa);
  // the toggle only decides short/ambiguous questions.
  const detected = detectLang(message);
  const lang: HelpLang =
    message.trim().split(/\s+/).length >= 4
      ? detected
      : body.lang === 'hinglish' || body.lang === 'en'
        ? body.lang
        : detected;

  // Authoritative plan from accounts.plan_tier (default 1).
  let plan = normalizePlanTier(body.plan ?? 1);
  try {
    const { data } = await ctx.supabase
      .from('accounts')
      .select('plan_tier')
      .eq('id', ctx.accountId)
      .maybeSingle();
    if (data) plan = normalizePlanTier(data.plan_tier);
  } catch {
    /* keep hint/default */
  }

  const screen = sanitizeScreenContext(body.screen);
  const brain = await askMuseBrain(message, plan, lang, screen);
  if (brain && !brain.escalate) {
    return NextResponse.json({
      answer: brain.answer,
      lang,
      plan,
      confidence: brain.confidence,
      matchedId: null,
      escalate: false,
      escalationUrl: escalationUrl(message, lang),
      source: 'muse-brain',
    });
  }

  // Local knowledge fallback (also when brain is unsure — the
  // local answer may still be confident; if not, escalate=true
  // and the UI offers the support ticket after this AI attempt).
  const local = answerHelp(message, { plan, lang, screen });
  if (brain?.escalate && !local.escalate) {
    return NextResponse.json(local);
  }
  if (brain?.escalate && local.escalate) {
    return NextResponse.json({
      ...local,
      answer: brain.answer,
      source: 'muse-brain',
    });
  }
  return NextResponse.json(local);
}
