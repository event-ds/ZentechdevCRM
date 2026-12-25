/**
 * Screen-aware context for the Duke assistant.
 * Collects ONLY safe, visible UI text: page, headings, buttons,
 * visible errors/alerts and counts. Never reads input values,
 * passwords, tokens or hidden nodes; redacts secret-looking text.
 */
export interface ScreenContext {
  path: string;
  page: string;
  plan?: number;
  headings: string[];
  actions: string[];
  errors: string[];
  counts: string[];
  visibleText: string;
}

const SECRET_RE =
  /(password|passwd|secret|token|api[_ -]?key|authorization|bearer\s+\S+|otp|verification code)\s*[:=]?\s*\S*/gi;
const LONG_SECRET_RE = /\b[A-Za-z0-9_\-]{32,}\b/g;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const PHONE_RE = /(\+?\d[\d\s-]{8,}\d)/g;

export function redactText(raw: string): string {
  return raw
    .replace(SECRET_RE, '$1 [hidden]')
    .replace(LONG_SECRET_RE, '[hidden]')
    .replace(EMAIL_RE, '[email hidden]')
    .replace(PHONE_RE, (m) => {
      const d = m.replace(/\D/g, '');
      return d.length >= 10 ? `••${d.slice(-4)}` : m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function pageName(path: string): string {
  const seg = path.split('/').filter(Boolean)[0] ?? 'dashboard';
  const names: Record<string, string> = {
    dashboard: 'Dashboard', inbox: 'WhatsApp Inbox', instagram: 'Instagram',
    contacts: 'Contacts', pipelines: 'Pipelines / Deals', broadcasts: 'Broadcasts',
    automations: 'Automations', flows: 'Flows', notifications: 'Notifications',
    ads: 'Meta Ads', studio: 'Studio OS', settings: 'Settings', agents: 'AI Agents',
    zendev: 'ZenDev (developer, locked)',
  };
  return names[seg] ?? seg;
}

function visible(el: Element): boolean {
  const r = (el as HTMLElement).getBoundingClientRect?.();
  if (!r || (r.width === 0 && r.height === 0)) return false;
  const s = getComputedStyle(el as HTMLElement);
  return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
}

function texts(selector: string, limit: number, maxLen = 120): string[] {
  if (typeof document === 'undefined') return [];
  const out: string[] = [];
  document.querySelectorAll(selector).forEach((el) => {
    if (out.length >= limit || !visible(el)) return;
    // Never harvest form values.
    if (el.closest('input,textarea,select,[data-duke-ignore]')) return;
    const t = redactText((el as HTMLElement).innerText ?? el.textContent ?? '');
    if (t && t.length <= maxLen && !out.includes(t)) out.push(t);
  });
  return out;
}

/** Collect safe screen context. Excludes Duke's own panel. */
const ERROR_RE =
  /not delivered|undelivered|business account (has been )?locked|account locked|restricted|message failed|failed to|delivery fail|error|unable to|invalid|denied|disconnected|opted out|24.hour window/i;

function scanVisibleErrors(): string[] {
  if (typeof document === 'undefined') return [];
  const found: string[] = [];
  // Tagged error notes first (e.g. failed-message reason under a bubble),
  // then alert/toast regions, then any short visible line matching an
  // error pattern — the failure note is a plain <p>, not role=alert.
  const push = (t: string) => {
    const clean = redactText(t);
    if (clean && clean.length <= 240 && !found.includes(clean)) found.push(clean);
  };
  texts('[data-duke-error]', 6, 240).forEach(push);
  texts('[role="alert"],[data-sonner-toast],[aria-live="assertive"]', 6, 240)
    .filter((t) => ERROR_RE.test(t)).forEach(push);
  if (found.length < 6) {
    document.querySelectorAll('p,span,div,li').forEach((el) => {
      if (found.length >= 6 || el.children.length > 0 || !visible(el)) return;
      if (el.closest('input,textarea,select,[data-duke-ignore]')) return;
      const t = (el as HTMLElement).innerText ?? '';
      if (t.length >= 8 && t.length <= 240 && ERROR_RE.test(t)) push(t);
    });
  }
  return found.slice(0, 6);
}

export function collectScreenContext(path: string, plan?: number): ScreenContext {
  const errors = scanVisibleErrors();
  const headings = texts('h1,h2,[role="heading"]', 8);
  const actions = texts('button,a[href]', 18, 60)
    .filter((t) => !/^(open chat|close chat|send question)$/i.test(t));
  let rawBody = typeof document !== 'undefined' ? (document.body?.innerText ?? '') : '';
  if (typeof document !== 'undefined') {
    document.querySelectorAll('[data-duke-ignore]').forEach((el) => {
      const t = (el as HTMLElement).innerText;
      if (t) rawBody = rawBody.replace(t, ' ');
    });
  }
  const bodyText = redactText(rawBody);
  const counts = Array.from(bodyText.matchAll(
    /(\d[\d,]*)\s+(unread|waiting|unassigned|new conversations?|contacts?|deals?|leads?|failed|resolved|notifications?)/gi
  )).slice(0, 8).map((m) => `${m[1]} ${m[2].toLowerCase()}`);
  return {
    path: path.slice(0, 200),
    page: pageName(path),
    plan,
    headings, actions, errors, counts,
    visibleText: [...errors, bodyText.slice(-1400)].join(' | ').slice(0, 1800),
  };
}

/** Validate/sanitize context arriving at the API (untrusted). */
export function sanitizeScreenContext(raw: unknown): ScreenContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const arr = (v: unknown, n: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string')
      .slice(0, n).map((x) => redactText(x).slice(0, 240)) : [];
  const path = typeof r.path === 'string' ? r.path.slice(0, 200) : '/dashboard';
  return {
    path,
    page: pageName(path),
    plan: typeof r.plan === 'number' ? r.plan : undefined,
    headings: arr(r.headings, 8),
    actions: arr(r.actions, 18),
    errors: arr(r.errors, 6),
    counts: arr(r.counts, 8),
    visibleText: typeof r.visibleText === 'string'
      ? redactText(r.visibleText).slice(0, 1800) : '',
  };
}

export function screenSummary(ctx: ScreenContext, lang: 'en' | 'hinglish'): string {
  const bits: string[] = [];
  if (ctx.errors.length) bits.push((lang === 'hinglish' ? 'Screen par error dikh raha hai: ' : 'I can see an error on screen: ') + ctx.errors[0]);
  if (ctx.counts.length) bits.push((lang === 'hinglish' ? 'Screen counts: ' : 'On-screen counts: ') + ctx.counts.join(', '));
  return bits.join('\n');
}
