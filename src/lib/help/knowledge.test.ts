import { describe, expect, it } from 'vitest';

import {
  answerHelp,
  detectLang,
  escalationUrl,
  HELP_KNOWLEDGE,
} from './knowledge';

describe('retrieval', () => {
  it('answers Instagram comment-to-DM questions', () => {
    const r = answerHelp('How does Instagram comment-to-DM work?', { plan: 1 });
    expect(r.matchedId).toBe('instagram-comment-dm');
    expect(r.escalate).toBe(false);
    expect(r.answer).toMatch(/Instagram/);
  });

  it('distinguishes any-comment vs specific keywords', () => {
    const r = answerHelp('Any comment vs specific keywords — which trigger?', {
      plan: 1,
    });
    expect(r.matchedId).toBe('instagram-trigger-type');
    expect(r.answer).toMatch(/Any comment/);
    expect(r.answer).toMatch(/Specific keywords/);
  });

  it('covers core CRM areas', () => {
    const cases: [string, string][] = [
      ['What does the dashboard show?', 'dashboard'],
      ['How do I reply in the WhatsApp inbox?', 'whatsapp-inbox'],
      ['How do I connect my WhatsApp number setup?', 'whatsapp-number-setup'],
      ['Why do I need a template outside the 24 hour window?', 'templates'],
      ['Customer sent STOP, opt out handling?', 'opt-out'],
      ['How do contacts and tags work?', 'contacts'],
      ['What are notifications and the bell badge?', 'notifications'],
      ['ZenDev is locked, what is the password?', 'zendev-locked'],
      ['Meta ads dashboard and ad leads?', 'meta-ads'],
    ];
    for (const [q, id] of cases) {
      expect(answerHelp(q, { plan: 3 }).matchedId, q).toBe(id);
    }
  });

  it('covers every Studio OS feature', () => {
    const cases: [string, string][] = [
      ['How do quotations work?', 'quotation'],
      ['Track advance payment and balance due', 'payments'],
      ['Date hold for a serious enquiry', 'date-hold'],
      ['Follow-up autopilot sequences for ghost leads', 'followup-autopilot'],
      ['Lead score hot lead priority', 'lead-score'],
      ['Missed call recovery', 'missed-call'],
      ['Google review and referral ask', 'reviews'],
      ['Event ops checklist and vendors', 'event-ops'],
      ['ROI report by lead source', 'roi'],
      ['Reactivation of old leads', 'reactivation'],
      ['Client portal link', 'client-portal'],
      ['Multi-language replies', 'multi-language'],
    ];
    for (const [q, id] of cases) {
      const r = answerHelp(q, { plan: 3 });
      expect(r.matchedId, q).toBe(id);
      expect(r.escalate, q).toBe(false);
    }
  });
});

describe('plan-aware gating (rebalanced)', () => {
  it('Plan 1: basic capture answers have no lock note', () => {
    const r = answerHelp('How do I reply in the WhatsApp inbox?', { plan: 1 });
    expect(r.answer).not.toMatch(/unlocks on Plan/);
  });

  it('Plan 1 asking about booking (Plan 2) gets lock + upgrade note', () => {
    const r = answerHelp('How does calendar booking and qualification work?', {
      plan: 1,
    });
    expect(r.matchedId).toBe('booking');
    expect(r.answer).toMatch(/unlocks on Plan 2/);
    expect(r.answer).toMatch(/currently on Plan 1/);
    expect(r.answer).toMatch(/ZenTechDev/);
  });

  it('Plan 1 asking about pipelines/broadcasts (Plan 2) is gated', () => {
    expect(
      answerHelp('How do pipelines and deal stages work?', { plan: 1 }).answer
    ).toMatch(/unlocks on Plan 2/);
    expect(answerHelp('How do broadcasts work?', { plan: 1 }).answer).toMatch(
      /unlocks on Plan 2/
    );
    expect(
      answerHelp('How do broadcasts work?', { plan: 2 }).answer
    ).not.toMatch(/unlocks on Plan/);
  });

  it('follow-up LITE is Plan 2, full autopilot is Plan 3', () => {
    const lite = HELP_KNOWLEDGE.find((e) => e.id === 'followup-lite');
    const full = HELP_KNOWLEDGE.find((e) => e.id === 'followup-autopilot');
    expect(lite?.minPlan).toBe(2);
    expect(full?.minPlan).toBe(3);
    const r = answerHelp('Welcome message and no-show reminder basics?', {
      plan: 2,
    });
    expect(r.matchedId).toBe('followup-lite');
    expect(r.answer).not.toMatch(/unlocks on Plan/);
  });

  it('Plan 2 asking about quotation (Plan 3) is gated; Plan 3 is not', () => {
    expect(answerHelp('How do quotations work?', { plan: 2 }).answer).toMatch(
      /unlocks on Plan 3/
    );
    expect(
      answerHelp('How do quotations work?', { plan: 3 }).answer
    ).not.toMatch(/unlocks on Plan/);
  });

  it('invalid/missing plan defaults to Plan 1', () => {
    expect(answerHelp('dashboard', {}).plan).toBe(1);
    expect(answerHelp('dashboard', { plan: null }).plan).toBe(1);
    expect(answerHelp('dashboard', { plan: 99 }).plan).toBe(3);
  });

  it('plan comparison names tiers with no pricing figures', () => {
    const r = answerHelp('Plan 1 vs 2 vs 3 difference?', { plan: 1 });
    expect(r.matchedId).toBe('plans-compare');
    expect(r.answer).toMatch(/basic capture/);
    expect(r.answer).toMatch(/qualification/);
    expect(r.answer).toMatch(/Studio OS/);
  });

  it('no entry contains pricing figures or currency amounts', () => {
    for (const entry of HELP_KNOWLEDGE) {
      for (const text of [entry.answer.en, entry.answer.hinglish]) {
        expect(text, entry.id).not.toMatch(
          /₹|\$|€|\bRs\.?\s*\d|\d+\s*(rupees|dollars|euros)\b/i
        );
      }
    }
  });
});

describe('language', () => {
  it('detects Hinglish and answers in Hinglish', () => {
    expect(detectLang('Broadcast kaise bhejte hain, mujhe batao')).toBe(
      'hinglish'
    );
    expect(detectLang('How do broadcasts work?')).toBe('en');
    const r = answerHelp('Instagram comment par DM kaise jaata hai, batao', {
      plan: 1,
    });
    expect(r.lang).toBe('hinglish');
    expect(r.answer).toMatch(/hai|karo|dekho/);
  });

  it('explicit lang override wins over auto-detect', () => {
    const r = answerHelp('How do broadcasts work?', {
      plan: 2,
      lang: 'hinglish',
    });
    expect(r.lang).toBe('hinglish');
  });
});

describe('escalation (AI first, ticket only when unsure)', () => {
  it('low-confidence question escalates with WhatsApp fallback link', () => {
    const r = answerHelp('xyzzy quantum flux capacitor warp', { plan: 1 });
    expect(r.escalate).toBe(true);
    expect(r.matchedId).toBeNull();
    expect(r.confidence).toBeLessThan(0.35);
    expect(r.answer).toMatch(/Not solved/);
    expect(r.answer).toMatch(/support ticket/);
    expect(r.escalationUrl).toContain('https://wa.me/917424354909?text=');
    expect(decodeURIComponent(r.escalationUrl)).toContain('quantum flux');
  });

  it('confident answers do not escalate', () => {
    const r = answerHelp('How does Instagram comment-to-DM work?', { plan: 1 });
    expect(r.escalate).toBe(false);
    expect(r.confidence).toBeGreaterThanOrEqual(0.35);
  });

  it('escalationUrl prefills the question', () => {
    const url = escalationUrl('mera sawaal hai', 'hinglish');
    expect(url.startsWith('https://wa.me/917424354909?text=')).toBe(true);
    expect(decodeURIComponent(url)).toContain('mera sawaal hai');
  });
});
