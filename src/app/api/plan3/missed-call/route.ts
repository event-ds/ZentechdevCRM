import { NextResponse, type NextRequest } from 'next/server';

import {
  insertTolerant,
  isMissingTable,
  pickStr,
  plan3Admin,
  plan3SecretOk,
  type Row,
} from '@/lib/plan3/public';

/**
 * POST /api/plan3/missed-call — missed-call webhook hook (Plan 3).
 *
 * A telephony provider (or an automation) posts a missed call here.
 * Guards, in order:
 *   1. If PLAN3_WEBHOOK_SECRET is set, `x-plan3-secret` must match.
 *   2. Consent: body.consent must be exactly true. No consent, no
 *      follow-up — ever.
 *   3. The account's plan3_settings.missed_call_enabled must be true.
 * On success it queues a plan3_followups row (+ a lead-score
 * placeholder row) and returns { queued: true }. It NEVER sends a
 * WhatsApp message directly — sending happens later, only through
 * the approved-template follow-up flow (see followups/run).
 *
 * Body: { account_id, phone|from|caller, name?, contact_id?,
 *         quotation_id?, consent: true }
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_BODY_BYTES = 64_000;
/** Follow-up becomes due shortly after the missed call. */
const FOLLOWUP_DELAY_MINUTES = 5;

function digitsOnly(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export async function POST(request: NextRequest) {
  if (!plan3SecretOk(request)) {
    return NextResponse.json({ error: 'invalid_secret' }, { status: 401 });
  }

  const raw = await request.text().catch(() => '');
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'too_large' }, { status: 413 });
  }
  let body: Row;
  try {
    body = JSON.parse(raw) as Row;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // Consent guard first: without explicit consent we do nothing at
  // all — no follow-up, no lead score, no message.
  if (body['consent'] !== true) {
    return NextResponse.json({ ok: true, queued: false, reason: 'no_consent' });
  }

  const accountId = pickStr(body, ['account_id', 'accountId']);
  const phoneRaw = pickStr(body, ['phone', 'from', 'caller', 'caller_number']);
  const phone = phoneRaw ? digitsOnly(phoneRaw) : '';
  if (!accountId) {
    return NextResponse.json({ error: 'account_id_required' }, { status: 400 });
  }
  if (!phone) {
    return NextResponse.json({ error: 'phone_required' }, { status: 400 });
  }

  const db = plan3Admin();
  if (!db) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }

  // Settings guard: missed-call follow-up must be enabled for this
  // account. Missing settings row / table fails closed.
  const { data: settings, error: settingsError } = await db
    .from('plan3_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle();
  if (settingsError && !isMissingTable(settingsError)) {
    console.error('[plan3] missed-call settings lookup failed:', settingsError.message);
    return NextResponse.json({ error: 'settings_lookup_failed' }, { status: 500 });
  }
  if (!settings || (settings as Row)['missed_call_enabled'] !== true) {
    return NextResponse.json({
      ok: true,
      queued: false,
      reason: 'missed_call_disabled',
    });
  }

  // Resolve the contact when we can (explicit id wins, else phone
  // match within the account). Unknown callers still queue — the
  // follow-up carries the phone in its payload.
  let contactId = pickStr(body, ['contact_id', 'contactId']);
  if (!contactId) {
    const { data: contact } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', accountId)
      .eq('phone', phone)
      .maybeSingle();
    contactId = contact ? pickStr(contact as Row, ['id']) : null;
  }

  const name = pickStr(body, ['name', 'caller_name']);
  const quotationId = pickStr(body, ['quotation_id', 'quotationId']);
  const dueAt = new Date(
    Date.now() + FOLLOWUP_DELAY_MINUTES * 60_000
  ).toISOString();

  // Lead-score placeholder: record the signal now; real scoring
  // (recency, intent, history) is a later Plan 3 slice. Best-effort.
  const score = await insertTolerant(db, 'plan3_lead_scores', {
    account_id: accountId,
    contact_id: contactId,
    phone,
    score: 10,
    source: 'missed_call',
    reason: 'Missed call with consent',
  });
  if (score.error && !score.missingTable) {
    console.error('[plan3] lead score insert failed:', score.error);
  }

  const followup = await insertTolerant(db, 'plan3_followups', {
    account_id: accountId,
    contact_id: contactId,
    quotation_id: quotationId,
    kind: 'missed_call',
    type: 'missed_call',
    status: 'pending',
    channel: 'whatsapp',
    due_at: dueAt,
    scheduled_at: dueAt,
    stop_on_reply: true,
    note: 'Missed call — send approved WhatsApp template only, never a direct free-form message.',
    payload: {
      phone,
      name,
      source: 'missed_call',
      consent: true,
      template_required: true,
    },
  });
  if (followup.error) {
    console.error('[plan3] missed-call followup insert failed:', followup.error);
    return NextResponse.json(
      { ok: false, queued: false, reason: 'queue_failed' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    queued: true,
    followup_id: followup.row ? pickStr(followup.row, ['id']) : null,
    due_at: dueAt,
  });
}
