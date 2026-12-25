/**
 * Plan 3 "Studio" hub — shared types + helpers.
 *
 * Backed by the plan3_* tables from migration 079. The UI reads with
 * select("*") and only writes the documented columns (+ account_id),
 * so it keeps working if the migration adds extra columns. If a table
 * does not exist yet, that tab shows an error banner instead of
 * crashing the whole hub.
 */

export const STUDIO_TABLES = {
  quotations: 'plan3_quotations',
  payments: 'plan3_payments',
  dateHolds: 'plan3_date_holds',
  followups: 'plan3_followups',
  leadScores: 'plan3_lead_scores',
  reviews: 'plan3_reviews',
  eventTasks: 'plan3_event_tasks',
} as const;

export type StudioTableKey = keyof typeof STUDIO_TABLES;

export interface QuotationItem {
  name: string;
  qty: number;
  rate: number;
}

export interface Quotation {
  id: string;
  account_id?: string | null;
  contact_id?: string | null;
  title?: string | null;
  client_name?: string | null;
  client_phone?: string | null;
  event_date?: string | null;
  city?: string | null;
  guests?: number | string | null;
  currency?: string | null;
  items?: QuotationItem[] | unknown;
  subtotal?: number | string | null;
  discount?: number | string | null;
  tax?: number | string | null;
  total?: number | string | null;
  status?: string | null;
  public_token?: string | null;
  terms?: string | null;
  created_at?: string | null;
}

export interface Payment {
  id: string;
  account_id?: string | null;
  quotation_id?: string | null;
  label?: string | null;
  amount?: number | string | null;
  due_date?: string | null;
  status?: string | null;
  upi_link?: string | null;
  payment_link?: string | null;
  created_at?: string | null;
}

export interface DateHold {
  id: string;
  account_id?: string | null;
  quotation_id?: string | null;
  event_date?: string | null;
  status?: string | null;
  note?: string | null;
  expires_at?: string | null;
  created_at?: string | null;
}

export interface Followup {
  id: string;
  account_id?: string | null;
  quotation_id?: string | null;
  kind?: string | null;
  due_at?: string | null;
  status?: string | null;
  message?: string | null;
  created_at?: string | null;
}

export interface LeadScore {
  id: string;
  account_id?: string | null;
  contact_id?: string | null;
  name?: string | null;
  client_name?: string | null;
  contact_name?: string | null;
  phone?: string | null;
  score?: number | string | null;
  band?: string | null;
  reasons?: string[] | string | unknown;
  summary?: string | null;
  created_at?: string | null;
}

export interface Review {
  id: string;
  account_id?: string | null;
  quotation_id?: string | null;
  client_name?: string | null;
  rating?: number | string | null;
  status?: string | null;
  google_review_url?: string | null;
  referral_code?: string | null;
  created_at?: string | null;
}

export interface EventTask {
  id: string;
  account_id?: string | null;
  quotation_id?: string | null;
  title?: string | null;
  vendor?: string | null;
  due_date?: string | null;
  status?: string | null;
  vendor_amount?: number | string | null;
  vendor_paid?: number | string | null;
  created_at?: string | null;
}

export interface StudioData {
  quotations: Quotation[];
  payments: Payment[];
  dateHolds: DateHold[];
  followups: Followup[];
  leadScores: LeadScore[];
  reviews: Review[];
  eventTasks: EventTask[];
}

export const EMPTY_STUDIO_DATA: StudioData = {
  quotations: [],
  payments: [],
  dateHolds: [],
  followups: [],
  leadScores: [],
  reviews: [],
  eventTasks: [],
};

/** Insert/update helpers provided by studio-client (toast + refetch). */
export interface StudioMutations {
  insert: (
    key: StudioTableKey,
    payload: Record<string, unknown>
  ) => Promise<Record<string, unknown> | null>;
  update: (
    key: StudioTableKey,
    id: string,
    patch: Record<string, unknown>
  ) => Promise<boolean>;
}

/** Coerce Postgres numeric (often returned as string) to a number. */
export function num(value: number | string | null | undefined): number {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

export function money(
  value: number | string | null | undefined,
  currency = 'INR'
): string {
  const code = (currency || 'INR').trim().toUpperCase();
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    }).format(num(value));
  } catch {
    return `${code} ${num(value).toLocaleString('en-IN', {
      maximumFractionDigits: 0,
    })}`;
  }
}

/** "2026-12-25" / ISO timestamp -> "25 Dec 2026" (local, no TZ shift). */
export function fmtDate(value: string | null | undefined): string {
  if (!value) return '—';
  const dateOnly = value.slice(0, 10);
  const d = new Date(`${dateOnly}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** ISO timestamp -> "25 Dec, 4:30 pm". */
export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function todayKey(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isPastDate(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.slice(0, 10) < todayKey();
}

export function quotationItems(q: Quotation): QuotationItem[] {
  if (!Array.isArray(q.items)) return [];
  return q.items.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const item = raw as Record<string, unknown>;
    return [
      {
        name: typeof item.name === 'string' ? item.name : '',
        qty: num(item.qty as number | string | null),
        rate: num(item.rate as number | string | null),
      },
    ];
  });
}

export function reasonList(reasons: LeadScore['reasons']): string[] {
  if (Array.isArray(reasons)) {
    return reasons.filter((r): r is string => typeof r === 'string' && !!r);
  }
  if (typeof reasons === 'string' && reasons.trim()) {
    return reasons
      .split(/[,;\n]/)
      .map((r) => r.trim())
      .filter(Boolean);
  }
  return [];
}

/** Unguessable public-link token for /quote/<token>. */
export function makePublicToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function quoteUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/quote/${token}`;
}

export function portalUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/portal/${token}`;
}

/**
 * Accept either a full upi:// link or a bare UPI id ("name@bank") and
 * return a tappable UPI pay link with the amount pre-filled.
 */
export function upiPayLink(
  value: string | null | undefined,
  amount: number,
  label?: string | null
): string | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  if (/^upi:\/\//i.test(v)) return v;
  if (/^[\w.\-]+@[\w.\-]+$/.test(v)) {
    const params = new URLSearchParams({ pa: v, cu: 'INR' });
    if (amount > 0) params.set('am', String(amount));
    if (label) params.set('tn', label.slice(0, 60));
    return `upi://pay?${params.toString()}`;
  }
  return v;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

const STATUS_TONES: Record<string, string> = {
  draft: 'bg-muted text-muted-foreground',
  pending: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  hold: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  sent: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  confirmed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  accepted: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  paid: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  done: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  received: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  published: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  released: 'bg-muted text-muted-foreground line-through',
  cancelled: 'bg-destructive/10 text-destructive',
  declined: 'bg-destructive/10 text-destructive',
  overdue: 'bg-destructive/10 text-destructive',
  hot: 'bg-red-500/15 text-red-700 dark:text-red-300',
  warm: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  cold: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
};

export function statusTone(status: string | null | undefined): string {
  return (
    STATUS_TONES[(status ?? '').trim().toLowerCase()] ??
    'bg-muted text-muted-foreground'
  );
}

export function prettyStatus(status: string | null | undefined): string {
  const s = (status ?? '').trim();
  if (!s) return '—';
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/[_-]+/g, ' ');
}
