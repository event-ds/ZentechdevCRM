import { describe, expect, it } from 'vitest';
import { evaluateHealth, formatHealthReport, diagnoseError, type HealthSnapshot } from './health';
import { parseHelpCommand, CONFIRM_REQUIRED } from './actions';
import { answerHelp } from './knowledge';

const snap: HealthSnapshot = {
  plan: 3,
  whatsapp: { configured: true, status: 'connected', failed7d: 3, lastError: 'Business Account locked — Business account has been locked.', openChats: 5, unassigned: 2, unread: 1 },
  instagram: { connected: true, activeRules: 1, failedEvents7d: 0 },
  metaAds: { connected: false },
  ai: { configured: true, active: true, autoReply: false },
  automations: { total: 4, active: 0 },
  flows: { total: 0, active: 0 },
  broadcasts: { drafts: 1, failedRecipients7d: null },
  funnel: { contacts: 120, openDeals: 8, followupsDue: 3 },
  system: { unreadNotifications: 4, openTickets: 1 },
};

describe('Duke full-power health', () => {
  it('tracks every channel/funnel/element with status + solution', () => {
    const checks = evaluateHealth(snap);
    expect(checks.map((c) => c.id)).toEqual(['whatsapp','instagram','meta-ads','ai-agent','automations','flows','broadcasts','funnel','system']);
    expect(checks.find((c) => c.id === 'whatsapp')?.status).toBe('blocked');
    expect(checks.find((c) => c.id === 'instagram')?.status).toBe('running');
    expect(checks.find((c) => c.id === 'flows')?.status).toBe('not_setup');
    expect(checks.every((c) => c.solution.en && c.solution.hinglish)).toBe(true);
    const report = formatHealthReport(checks, 'hinglish');
    expect(report).toContain('⛔ WhatsApp');
    expect(report).toContain('ticket banao');
  });
  it('diagnoses known errors with solutions', () => {
    expect(diagnoseError('Not delivered: Business Account locked', 'en')?.command).toBe('ticket banao');
    expect(diagnoseError('24-hour window closed', 'en')?.cause).toMatch(/24-hour/);
    expect(diagnoseError('random text', 'en')).toBeNull();
  });
  it('parses full-power commands; send/delete need confirm', () => {
    expect(parseHelpCommand('full check karo')).toMatchObject({ type: 'health_check' });
    expect(parseHelpCommand('WhatsApp status batao')).toMatchObject({ type: 'health_check', scope: 'whatsapp' });
    expect(parseHelpCommand('fix karo')).toMatchObject({ type: 'fix_issue' });
    expect(parseHelpCommand('ticket banao')).toMatchObject({ type: 'create_ticket' });
    const send = parseHelpCommand('send: Hello, your booking is confirmed');
    expect(send).toMatchObject({ type: 'send_message' });
    expect(CONFIRM_REQUIRED.has(send!.type)).toBe(true);
    const del = parseHelpCommand('delete contact Rahul');
    expect(del).toMatchObject({ type: 'delete_contact' });
    expect(CONFIRM_REQUIRED.has(del!.type)).toBe(true);
  });
  it('trained on every CRM element', () => {
    for (const [q, id] of [['How do flows work?','flows'],['automations logs','automations'],['quick replies','quick-replies'],['api key kahan hai','api-keys'],['full check karo matlab','health-check']] as const) {
      const a = answerHelp(q, { plan: 3 });
      expect(a.escalate, q).toBe(false);
      expect(a.matchedId, q).toBe(id);
    }
  });
});
