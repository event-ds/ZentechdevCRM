import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { normalizePlanTier } from '@/lib/plan-gate';
import { evaluateHealth, formatHealthReport, type HealthSnapshot } from '@/lib/help/health';

/**
 * GET /api/help/health?lang=en|hinglish&scope=whatsapp|instagram|...
 * Duke full check: every channel/funnel/element, running or not,
 * with solutions. Account-scoped, read-only, each probe fails soft
 * to "unknown" — one missing table never breaks the report.
 * Never returns secrets/tokens.
 */
export async function GET(request: Request) {
  let ctx;
  try { ctx = await requireRole('viewer'); } catch (err) { return toErrorResponse(err); }
  const url = new URL(request.url);
  const lang = url.searchParams.get('lang') === 'hinglish' ? 'hinglish' : 'en';
  const scope = url.searchParams.get('scope') ?? undefined;
  const db = ctx.supabase;
  const since7d = new Date(Date.now() - 7 * 864e5).toISOString();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const count = async (table: string, build?: (q: any) => any): Promise<number | null> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any = db.from(table).select('id', { count: 'exact', head: true }).eq('account_id', ctx.accountId);
      if (build) q = build(q);
      const { count: n, error } = await q;
      return error ? null : (n ?? 0);
    } catch { return null; }
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const one = async (table: string, cols: string): Promise<any | null> => {
    try {
      const { data, error } = await db.from(table).select(cols).eq('account_id', ctx.accountId).maybeSingle();
      return error ? null : data;
    } catch { return null; }
  };

  const [acct, waCfg, igAcct, adsConn, aiCfg, lastFail] = await Promise.all([
    one('accounts', 'plan_tier'),
    one('whatsapp_config', 'status'),
    one('ig_accounts', 'id'),
    one('meta_ads_connections', 'id'),
    one('ai_configs', 'is_active, auto_reply_enabled'),
    (async () => {
      try {
        const { data } = await db.from('messages')
          .select('error_title, error_details, created_at')
          .eq('account_id', ctx.accountId).eq('status', 'failed')
          .order('created_at', { ascending: false }).limit(1).maybeSingle();
        return data;
      } catch { return null; }
    })(),
  ]);

  const [failed7d, openChats, unassigned, unreadChats, igRules, igFailed,
    autoTotal, autoActive, flowTotal, flowActive, bcDrafts, contacts,
    openDeals, followupsDue, unreadNotifs, openTickets] = await Promise.all([
    count('messages', (q) => q.eq('status', 'failed').gte('created_at', since7d)),
    count('conversations', (q) => q.eq('status', 'open')),
    count('conversations', (q) => q.eq('status', 'open').is('assigned_agent_id', null)),
    count('conversations', (q) => q.gt('unread_count', 0)),
    count('ig_comment_rules', (q) => q.eq('is_active', true)),
    count('ig_comment_events', (q) => q.eq('status', 'failed').gte('created_at', since7d)),
    count('automations'), count('automations', (q) => q.eq('is_active', true)),
    count('flows'), count('flows', (q) => q.eq('is_active', true)),
    count('broadcasts', (q) => q.eq('status', 'draft')),
    count('contacts'),
    count('deals', (q) => q.eq('status', 'open')),
    count('plan3_followups', (q) => q.lte('due_at', new Date().toISOString())),
    count('notifications', (q) => q.eq('is_read', false)),
    count('support_tickets', (q) => q.in('status', ['open', 'in_progress'])),
  ]);

  const snapshot: HealthSnapshot = {
    plan: normalizePlanTier(acct?.plan_tier ?? 1),
    whatsapp: {
      configured: waCfg ? waCfg.status === 'connected' : false,
      status: waCfg?.status ?? null,
      failed7d, openChats, unassigned, unread: unreadChats,
      lastError: lastFail ? [lastFail.error_title, lastFail.error_details].filter(Boolean).join(' — ') : null,
    },
    instagram: { connected: Boolean(igAcct), activeRules: igRules, failedEvents7d: igFailed },
    metaAds: { connected: Boolean(adsConn) },
    ai: { configured: Boolean(aiCfg), active: aiCfg?.is_active ?? null, autoReply: aiCfg?.auto_reply_enabled ?? null },
    automations: { total: autoTotal, active: autoActive },
    flows: { total: flowTotal, active: flowActive },
    broadcasts: { drafts: bcDrafts, failedRecipients7d: null },
    funnel: { contacts, openDeals, followupsDue },
    system: { unreadNotifications: unreadNotifs, openTickets },
  };
  const checks = evaluateHealth(snapshot);
  return NextResponse.json({ checks, report: formatHealthReport(checks, lang, scope), plan: snapshot.plan });
}
