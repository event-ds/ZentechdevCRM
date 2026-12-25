import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';

/**
 * Plan 3 public surfaces (Team C) — server-only helpers.
 *
 * Public, unauthenticated, token-gated reads/writes for:
 *   /quote/[token]   — plan3_quotations by public_token
 *   /portal/[token]  — plan3_portal_links magic link
 *   /api/plan3/*     — missed-call webhook hook + follow-up runner
 *
 * Everything runs through the service-role client (same pattern as
 * src/lib/instagram/server.ts `admin()`); the token in the URL is the
 * credential, so callers must only ever expose the single row the
 * token resolves to. Never return raw rows to the client wholesale —
 * pages pick the fields they render.
 *
 * Schema note: migration 079 (plan3_* tables) is landing in parallel,
 * so reads use `select('*')` + tolerant field pickers and writes strip
 * unknown columns on a PostgREST "column not found" error and retry.
 * That keeps these routes working if a column is named slightly
 * differently (e.g. `token` vs `public_token`) instead of 500ing a
 * client-facing link. Canonical names assumed:
 *   plan3_quotations   public_token, status, viewed_at, accepted_at,
 *                      declined_at, event_date, currency, subtotal,
 *                      discount_amount, tax_amount, total, terms,
 *                      items (jsonb) OR plan3_quotation_items rows
 *   plan3_portal_links token|public_token, quotation_id, expires_at,
 *                      revoked_at
 *   plan3_payments     quotation_id, label, amount, due_date, status,
 *                      paid_at
 *   plan3_event_tasks  quotation_id, title, due_date, status
 *   plan3_date_holds   account_id, quotation_id, event_date, status
 *   plan3_settings     account_id, missed_call_enabled
 *   plan3_followups    account_id, contact_id, quotation_id, kind,
 *                      status, due_at, channel, payload, note
 *   plan3_lead_scores  account_id, contact_id, phone, score, source
 */

export type Row = Record<string, unknown>;

let _admin: SupabaseClient | null = null;

/** Service-role client, or null when env is not configured. */
export function plan3Admin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  _admin ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _admin;
}

// ------------------------------------------------------------------
// Tolerant row access
// ------------------------------------------------------------------

export function pick(row: Row | null | undefined, keys: string[]): unknown {
  if (!row) return undefined;
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

export function pickStr(
  row: Row | null | undefined,
  keys: string[]
): string | null {
  const v = pick(row, keys);
  return typeof v === 'string' && v.trim() ? v : null;
}

export function pickNum(
  row: Row | null | undefined,
  keys: string[]
): number | null {
  const v = pick(row, keys);
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function isMissingTable(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (/plan3_/.test(error.message ?? '') &&
      /(does not exist|schema cache|not find)/i.test(error.message ?? ''))
  );
}

function unknownColumn(
  error: { code?: string; message?: string } | null
): string | null {
  if (!error) return null;
  // PostgREST: "Could not find the 'foo' column of 'plan3_x' in the schema cache"
  const m = /could not find the '([^']+)' column/i.exec(error.message ?? '');
  if (m) return m[1];
  // Postgres: column "foo" of relation "plan3_x" does not exist
  const m2 = /column "([^"]+)"/i.exec(error.message ?? '');
  if (error.code === '42703' && m2) return m2[1];
  return null;
}

/**
 * Insert, dropping columns the live schema doesn't have (one retry per
 * unknown column, bounded). Returns the inserted row when selectable.
 * Missing table -> { row: null, missingTable: true }, never throws.
 */
export async function insertTolerant(
  db: SupabaseClient,
  table: string,
  values: Row
): Promise<{ row: Row | null; error: string | null; missingTable: boolean }> {
  let payload: Row = { ...values };
  for (let attempt = 0; attempt < 12; attempt++) {
    const { data, error } = await db
      .from(table)
      .insert(payload)
      .select('*')
      .maybeSingle();
    if (!error) return { row: (data as Row) ?? null, error: null, missingTable: false };
    if (isMissingTable(error)) {
      return { row: null, error: error.message, missingTable: true };
    }
    const col = unknownColumn(error);
    if (col && col in payload) {
      const next = { ...payload };
      delete next[col];
      payload = next;
      continue;
    }
    // Unique violation etc. — surface, don't retry blindly.
    return { row: null, error: error.message, missingTable: false };
  }
  return { row: null, error: 'too_many_unknown_columns', missingTable: false };
}

/** Update by id with the same unknown-column tolerance. Never throws. */
export async function updateTolerant(
  db: SupabaseClient,
  table: string,
  id: string,
  values: Row
): Promise<{ ok: boolean; error: string | null }> {
  let payload: Row = { ...values };
  for (let attempt = 0; attempt < 12; attempt++) {
    if (Object.keys(payload).length === 0) return { ok: true, error: null };
    const { error } = await db.from(table).update(payload).eq('id', id);
    if (!error) return { ok: true, error: null };
    const col = unknownColumn(error);
    if (col && col in payload) {
      const next = { ...payload };
      delete next[col];
      payload = next;
      continue;
    }
    return { ok: false, error: error.message };
  }
  return { ok: false, error: 'too_many_unknown_columns' };
}

/** Fetch one row by token, trying each candidate token column. */
async function fetchByToken(
  db: SupabaseClient,
  table: string,
  token: string,
  columns: string[]
): Promise<Row | null> {
  for (const col of columns) {
    const { data, error } = await db
      .from(table)
      .select('*')
      .eq(col, token)
      .maybeSingle();
    if (!error) return (data as Row) ?? null;
    if (isMissingTable(error)) return null;
    if (unknownColumn(error) === col) continue; // try next column name
    console.error(`[plan3] ${table} lookup failed:`, error.message);
    return null;
  }
  return null;
}

/** Fetch rows by a foreign key; missing table -> []. Never throws. */
export async function fetchByFk(
  db: SupabaseClient,
  table: string,
  fk: string,
  value: string
): Promise<Row[]> {
  const { data, error } = await db.from(table).select('*').eq(fk, value);
  if (error) {
    if (!isMissingTable(error)) {
      console.error(`[plan3] ${table} fetch failed:`, error.message);
    }
    return [];
  }
  return (data as Row[]) ?? [];
}

// ------------------------------------------------------------------
// Formatting
// ------------------------------------------------------------------

export function formatMoney(amount: number | null, currency: string | null): string {
  if (amount === null) return '—';
  const code = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString('en-IN')}`;
  }
}

export function formatDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}


/** Plan 3 gate for public links: downgraded accounts lose portal/quote. */
async function accountIsPlan3(db: SupabaseClient, accountId: string | null): Promise<boolean> {
  if (!accountId) return false;
  const { data, error } = await db.from('accounts').select('plan_tier').eq('id', accountId).maybeSingle();
  if (error) return false;
  return Number((data as Row | null)?.['plan_tier']) >= 3;
}
export function safeDecodeToken(token: string): string {
  try { return decodeURIComponent(token); } catch { return token; }
}

// ------------------------------------------------------------------
// Quotations
// ------------------------------------------------------------------

export interface QuoteItem {
  name: string;
  detail: string | null;
  qty: number | null;
  unitPrice: number | null;
  amount: number | null;
}

export interface QuotationView {
  row: Row;
  id: string;
  status: string;
  title: string;
  clientName: string | null;
  eventDate: string | null;
  eventLocation: string | null;
  currency: string;
  items: QuoteItem[];
  subtotal: number | null;
  discount: number | null;
  tax: number | null;
  total: number | null;
  terms: string | null;
  notes: string | null;
  validUntil: string | null;
  expired: boolean;
  acceptedAt: string | null;
  declinedAt: string | null;
}

function normalizeItems(raw: unknown): QuoteItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((i): i is Row => typeof i === 'object' && i !== null)
    .map((i) => {
      const qty = pickNum(i, ['qty', 'quantity', 'count']);
      const unitPrice = pickNum(i, ['unit_price', 'price', 'rate', 'unitPrice']);
      const amount =
        pickNum(i, ['amount', 'total', 'line_total', 'lineTotal']) ??
        (qty !== null && unitPrice !== null ? qty * unitPrice : unitPrice);
      return {
        name:
          pickStr(i, ['name', 'label', 'title', 'item', 'service', 'description']) ??
          'Item',
        detail: pickStr(i, ['detail', 'details', 'note', 'notes']),
        qty,
        unitPrice,
        amount,
      };
    });
}

export async function loadQuotationItems(
  db: SupabaseClient,
  quotation: Row
): Promise<QuoteItem[]> {
  const inline = normalizeItems(quotation['items']);
  if (inline.length > 0) return inline;
  const id = pickStr(quotation, ['id']);
  if (!id) return [];
  const rows = await fetchByFk(db, 'plan3_quotation_items', 'quotation_id', id);
  rows.sort(
    (a, b) =>
      (pickNum(a, ['sort_order', 'position']) ?? 0) -
      (pickNum(b, ['sort_order', 'position']) ?? 0)
  );
  return normalizeItems(rows);
}

export function toQuotationView(row: Row, items: QuoteItem[]): QuotationView {
  const itemsTotal = items.reduce((sum, i) => sum + (i.amount ?? 0), 0);
  const subtotal =
    pickNum(row, ['subtotal', 'sub_total']) ??
    (items.length ? itemsTotal : null);
  const discount = pickNum(row, ['discount_amount', 'discount']);
  const tax = pickNum(row, ['tax_amount', 'tax', 'gst_amount', 'gst']);
  const total =
    pickNum(row, ['total', 'grand_total', 'total_amount', 'amount']) ??
    (subtotal !== null
      ? subtotal - (discount ?? 0) + (tax ?? 0)
      : null);
  const validUntil = pickStr(row, ['valid_until', 'expires_at', 'expiry_date']);
  const status = (pickStr(row, ['status']) ?? 'sent').toLowerCase();
  return {
    row,
    id: pickStr(row, ['id']) ?? '',
    status,
    title: pickStr(row, ['title', 'name']) ?? 'Quotation',
    clientName: pickStr(row, ['client_name', 'customer_name', 'name']),
    eventDate: pickStr(row, ['event_date', 'date']),
    eventLocation: pickStr(row, ['event_location', 'location', 'venue', 'city']),
    currency: pickStr(row, ['currency']) ?? 'INR',
    items,
    subtotal,
    discount,
    tax,
    total,
    terms: pickStr(row, ['terms', 'terms_and_conditions', 'terms_text']),
    notes: pickStr(row, ['notes', 'note', 'description']),
    validUntil,
    expired:
      status === 'expired' ||
      (validUntil !== null &&
        new Date(validUntil).getTime() < Date.now() &&
        !['accepted', 'declined'].includes(status)),
    acceptedAt: pickStr(row, ['accepted_at']),
    declinedAt: pickStr(row, ['declined_at']),
  };
}

/**
 * Resolve a public quote token. Side effect (per spec): first view of a
 * `sent` quotation stamps viewed_at and moves status to `viewed`.
 */
export async function getQuotationByToken(
  token: string
): Promise<QuotationView | null> {
  const db = plan3Admin();
  if (!db || !token) return null;
  const row = await fetchByToken(db, 'plan3_quotations', token, [
    'public_token',
    'token',
  ]);
  if (!row) return null;
  if (!(await accountIsPlan3(db, pickStr(row, ['account_id'])))) return null;

  const status = (pickStr(row, ['status']) ?? '').toLowerCase();
  const id = pickStr(row, ['id']);
  if (id && status === 'sent') {
    const now = new Date().toISOString();
    const { ok, error } = await updateTolerant(db, 'plan3_quotations', id, {
      viewed_at: pickStr(row, ['viewed_at']) ?? now,
      status: 'viewed',
    });
    if (ok) {
      row['status'] = 'viewed';
      row['viewed_at'] = row['viewed_at'] ?? now;
    } else {
      console.error('[plan3] mark viewed failed:', error);
    }
  }

  const items = await loadQuotationItems(db, row);
  return toQuotationView(row, items);
}

export type QuoteDecision = 'accepted' | 'declined';

/**
 * Accept / decline a quotation by public token.
 * - Only `sent` / `viewed` quotations can be decided; repeating the
 *   same decision is idempotent, flipping a decided quote is refused.
 * - Accept stamps accepted_at and, when event_date is set, creates a
 *   plan3_date_holds row (best-effort: a hold failure never undoes
 *   the acceptance, it is reported in the result instead).
 */
export async function respondToQuotation(
  token: string,
  decision: QuoteDecision
): Promise<{ ok: boolean; status: string; dateHoldCreated: boolean; error?: string }> {
  const db = plan3Admin();
  if (!db || !token) return { ok: false, status: 'unknown', dateHoldCreated: false, error: 'not_configured' };

  const row = await fetchByToken(db, 'plan3_quotations', token, [
    'public_token',
    'token',
  ]);
  if (!row) return { ok: false, status: 'not_found', dateHoldCreated: false, error: 'not_found' };
  if (!(await accountIsPlan3(db, pickStr(row, ['account_id'])))) return { ok: false, status: 'not_found', dateHoldCreated: false, error: 'not_found' };

  const id = pickStr(row, ['id']) ?? '';
  const status = (pickStr(row, ['status']) ?? '').toLowerCase();
  if (status === decision) {
    return { ok: true, status, dateHoldCreated: false };
  }
  if (!['sent', 'viewed'].includes(status)) {
    return { ok: false, status, dateHoldCreated: false, error: 'already_decided' };
  }
  const validUntil = pickStr(row, ['valid_until', 'expires_at']);
  if (validUntil && new Date(validUntil).getTime() < Date.now()) {
    return { ok: false, status: 'expired', dateHoldCreated: false, error: 'expired' };
  }

  const now = new Date().toISOString();
  const { ok, error } = await updateTolerant(db, 'plan3_quotations', id, {
    status: decision,
    ...(decision === 'accepted'
      ? { accepted_at: now }
      : { declined_at: now }),
  });
  if (!ok) {
    console.error('[plan3] quote decision update failed:', error);
    return { ok: false, status, dateHoldCreated: false, error: 'update_failed' };
  }

  let dateHoldCreated = false;
  const eventDate = pickStr(row, ['event_date', 'date']);
  if (decision === 'accepted' && eventDate) {
    const hold = await insertTolerant(db, 'plan3_date_holds', {
      account_id: pickStr(row, ['account_id']),
      quotation_id: id,
      contact_id: pickStr(row, ['contact_id']),
      event_date: eventDate,
      hold_date: eventDate,
      status: 'held',
      source: 'quotation_accepted',
      note: `Auto-hold from accepted quotation ${id}`,
    });
    dateHoldCreated = !hold.error;
    if (hold.error) {
      console.error('[plan3] date hold insert failed:', hold.error);
    }
  }

  return { ok: true, status: decision, dateHoldCreated };
}

// ------------------------------------------------------------------
// Client portal (magic link)
// ------------------------------------------------------------------

export interface PortalView {
  quotation: QuotationView;
  payments: Row[];
  tasks: Row[];
  paidTotal: number;
  balance: number | null;
}

export async function getPortalByToken(token: string): Promise<PortalView | null> {
  const db = plan3Admin();
  if (!db || !token) return null;

  const link = await fetchByToken(db, 'plan3_portal_links', token, [
    'token',
    'public_token',
  ]);
  if (!link) return null;
  if (pickStr(link, ['revoked_at'])) return null;
  if (link['is_active'] === false || link['active'] === false) return null;
  const expiresAt = pickStr(link, ['expires_at', 'valid_until']);
  if (expiresAt && new Date(expiresAt).getTime() < Date.now()) return null;

  const quotationId = pickStr(link, ['quotation_id', 'quote_id']);
  if (!quotationId) return null;
  const { data, error } = await db
    .from('plan3_quotations')
    .select('*')
    .eq('id', quotationId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as Row;
  const linkAccount = pickStr(link, ['account_id']);
  if (linkAccount && pickStr(row, ['account_id']) !== linkAccount) return null;
  if (!(await accountIsPlan3(db, linkAccount ?? pickStr(row, ['account_id'])))) return null;

  const [items, payments, tasks] = await Promise.all([
    loadQuotationItems(db, row),
    fetchByFk(db, 'plan3_payments', 'quotation_id', quotationId),
    fetchByFk(db, 'plan3_event_tasks', 'quotation_id', quotationId),
  ]);

  const acct = pickStr(row, ['account_id']);
  const ownPayments = payments.filter((x) => !acct || pickStr(x, ['account_id']) === acct);
  const ownTasks = tasks.filter((x) => !acct || pickStr(x, ['account_id']) === acct);
  const quotation = toQuotationView(row, items);
  const paidTotal = ownPayments
    .filter((p) => {
      const s = (pickStr(p, ['status']) ?? '').toLowerCase();
      return s === 'paid' || s === 'completed' || Boolean(pickStr(p, ['paid_at']));
    })
    .reduce((sum, p) => sum + (pickNum(p, ['amount', 'paid_amount']) ?? 0), 0);

  return {
    quotation,
    payments: ownPayments,
    tasks: ownTasks,
    paidTotal,
    balance: quotation.total !== null ? quotation.total - paidTotal : null,
  };
}

// ------------------------------------------------------------------
// Webhook / cron secret guard
// ------------------------------------------------------------------

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * If PLAN3_WEBHOOK_SECRET is set, the request must carry it in the
 * `x-plan3-secret` header. Unset env = guard disabled (local/dev),
 * matching the spec ("matching env PLAN3_WEBHOOK_SECRET if set").
 */
export function plan3SecretOk(request: Request): boolean {
  const expected = process.env.PLAN3_WEBHOOK_SECRET?.trim();
  if (!expected) return true;
  const provided = request.headers.get('x-plan3-secret')?.trim() ?? '';
  return provided.length > 0 && safeEqual(provided, expected);
}

/** Cron guard: PLAN3_WEBHOOK_SECRET header or CRON_SECRET bearer, if set. */
export function plan3CronOk(request: Request): boolean {
  if (plan3SecretOk(request) && process.env.PLAN3_WEBHOOK_SECRET?.trim()) {
    return true;
  }
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const auth = request.headers.get('authorization')?.trim() ?? '';
    if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7), cronSecret)) {
      return true;
    }
  }
  // Neither secret configured -> open (dev), same rule as webhook hook.
  return !process.env.PLAN3_WEBHOOK_SECRET?.trim() && !cronSecret;
}
