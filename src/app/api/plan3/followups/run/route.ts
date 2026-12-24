import { NextResponse, type NextRequest } from 'next/server';

import {
  isMissingTable,
  pickStr,
  plan3Admin,
  plan3CronOk,
  updateTolerant,
  type Row,
} from '@/lib/plan3/public';

/**
 * GET|POST /api/plan3/followups/run — cron-style follow-up runner.
 *
 * Lists due `pending` plan3_followups and marks each one `due`
 * (reminder due for the team / template sender). It NEVER sends a
 * WhatsApp message directly: outside the 24h window a send requires
 * an approved template, and that send path is deliberately separate.
 *
 * Stop-on-reply: if the contact has sent an inbound WhatsApp message
 * (messages.sender_type = 'customer') after the follow-up was
 * created, the follow-up is marked `stopped` instead of `due` — a
 * human conversation is already happening, don't pile on.
 *
 * Auth: x-plan3-secret (PLAN3_WEBHOOK_SECRET) or Bearer CRON_SECRET,
 * enforced only when the corresponding env is set (Vercel Cron sends
 * the CRON_SECRET bearer automatically when configured).
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BATCH_LIMIT = 100;

async function hasRepliedSince(
  db: NonNullable<ReturnType<typeof plan3Admin>>,
  contactId: string,
  sinceIso: string | null
): Promise<boolean> {
  const { data: convs, error } = await db
    .from('conversations')
    .select('id')
    .eq('contact_id', contactId);
  if (error || !convs?.length) return false;
  const ids = (convs as Row[])
    .map((c) => pickStr(c, ['id']))
    .filter((v): v is string => Boolean(v));
  if (!ids.length) return false;

  let query = db
    .from('messages')
    .select('id')
    .in('conversation_id', ids)
    .eq('sender_type', 'customer')
    .limit(1);
  if (sinceIso) query = query.gt('created_at', sinceIso);
  const { data, error: msgError } = await query;
  if (msgError) return false;
  return Boolean(data?.length);
}

async function run(request: NextRequest) {
  if (!plan3CronOk(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const db = plan3Admin();
  if (!db) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }

  const now = new Date().toISOString();
  // due_at is canonical; fall back to scheduled_at if 079 names it so.
  let rows: Row[] = [];
  for (const dueCol of ['due_at', 'scheduled_at']) {
    const { data, error } = await db
      .from('plan3_followups')
      .select('*')
      .eq('status', 'pending')
      .lte(dueCol, now)
      .order(dueCol, { ascending: true })
      .limit(BATCH_LIMIT);
    if (!error) {
      rows = (data as Row[]) ?? [];
      break;
    }
    if (isMissingTable(error)) {
      return NextResponse.json({
        ok: true,
        checked: 0,
        due: 0,
        stopped: 0,
        note: 'plan3_followups table not present yet (migration 079 pending)',
      });
    }
    // Unknown due column -> try the next name; anything else is fatal.
    if (!/could not find|does not exist/i.test(error.message)) {
      console.error('[plan3] followups run query failed:', error.message);
      return NextResponse.json({ error: 'query_failed' }, { status: 500 });
    }
  }

  let due = 0;
  let stopped = 0;
  const dueIds: string[] = [];

  for (const row of rows) {
    const id = pickStr(row, ['id']);
    if (!id) continue;
    const contactId = pickStr(row, ['contact_id']);
    const stopOnReply = row['stop_on_reply'] !== false;

    if (
      stopOnReply &&
      contactId &&
      (await hasRepliedSince(db, contactId, pickStr(row, ['created_at'])))
    ) {
      const { ok, error } = await updateTolerant(db, 'plan3_followups', id, {
        status: 'stopped',
        stopped_at: now,
        note: 'Stopped: contact replied after this follow-up was queued (stop-on-reply).',
      });
      if (ok) stopped++;
      else console.error('[plan3] followup stop failed:', error);
      continue;
    }

    const { ok, error } = await updateTolerant(db, 'plan3_followups', id, {
      status: 'due',
      due_marked_at: now,
      note: 'Reminder due. Send only via an approved WhatsApp template — no direct free-form send from the runner. Stop if the contact replies.',
    });
    if (ok) {
      due++;
      dueIds.push(id);
    } else {
      console.error('[plan3] followup due-mark failed:', error);
    }
  }

  return NextResponse.json({
    ok: true,
    checked: rows.length,
    due,
    stopped,
    due_ids: dueIds,
    note: 'No messages sent by this runner; due follow-ups require an approved template send.',
  });
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
