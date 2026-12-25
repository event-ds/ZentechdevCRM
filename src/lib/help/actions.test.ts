import { describe, expect, it } from 'vitest';
import { parseHelpCommand, CONFIRM_REQUIRED } from './actions';
import { redactText, sanitizeScreenContext, pageName } from './screen-context';
import { answerHelp } from './knowledge';

describe('Duke commands', () => {
  it('navigates EN + Hinglish', () => {
    expect(parseHelpCommand('Open Instagram')).toMatchObject({ type: 'navigate', path: '/instagram' });
    expect(parseHelpCommand('WhatsApp kholo')).toMatchObject({ type: 'navigate', path: '/inbox' });
  });
  it('creates contact/deal/drafts with confirm', () => {
    const c = parseHelpCommand('Create contact Rahul Sharma 9876543210');
    expect(c).toMatchObject({ type: 'create_contact', name: 'Rahul Sharma', phone: '9876543210' });
    expect(CONFIRM_REQUIRED.has(c!.type)).toBe(true);
    expect(parseHelpCommand('Create deal Wedding booking 15999')).toMatchObject({ type: 'create_deal', value: 15999 });
    expect(parseHelpCommand('Broadcast draft banao Diwali offer')).toMatchObject({ type: 'create_broadcast_draft' });
    expect(parseHelpCommand('Create automation draft Welcome reply')).toMatchObject({ type: 'create_automation_draft' });
  });
  it('assign/resolve/search/screen', () => {
    expect(parseHelpCommand('Assign this chat to me')).toMatchObject({ type: 'assign_conversation', assignee: 'me' });
    expect(parseHelpCommand('Chat resolve karo')).toMatchObject({ type: 'resolve_conversation' });
    expect(parseHelpCommand('Search contact Rahul')).toMatchObject({ type: 'search_contacts', query: 'Rahul' });
    expect(parseHelpCommand('Screen par kya hai?')).toMatchObject({ type: 'screen_status' });
  });
  it('questions are not commands', () => {
    expect(parseHelpCommand('How do broadcasts work?')).toBeNull();
    expect(parseHelpCommand('Instagram comment-to-DM kaise kaam karta hai?')).toBeNull();
  });
});

describe('screen context safety', () => {
  it('redacts secrets, emails, phones', () => {
    const out = redactText('password: hunter2 token abcdefghijklmnopqrstuvwxyz123456 mail a@b.com call 9876543210');
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('a@b.com');
    expect(out).not.toContain('9876543210');
    expect(out).toContain('3210');
  });
  it('sanitizes untrusted context', () => {
    const ctx = sanitizeScreenContext({ path: '/inbox', errors: ['Failed: api_key=xyzsecret'], counts: ['2 unread'] });
    expect(ctx?.page).toBe('WhatsApp Inbox');
    expect(ctx?.errors[0]).not.toContain('xyzsecret');
    expect(pageName('/instagram')).toBe('Instagram');
  });
  it('answer is screen-aware', () => {
    const a = answerHelp('message failed kyun hua', {
      lang: 'hinglish',
      screen: { path: '/inbox', page: 'WhatsApp Inbox', headings: [], actions: [], errors: ['1 Failed message'], counts: ['2 unread'], visibleText: '' },
    });
    expect(a.answer).toContain('WhatsApp Inbox');
    expect(a.answer).toContain('1 Failed message');
  });
});

describe('Duke screen-error diagnosis (screenshot regression)', () => {
  const screen = { path: '/inbox', page: 'WhatsApp Inbox', headings: [], actions: [], errors: ['Not delivered: Business Account locked — Business account has been locked.'], counts: [], visibleText: '' };
  it('answers why msg failed directly in English, no unsure fallback', () => {
    const a = answerHelp('Why the msg failed on the screen', { lang: 'en', screen });
    expect(a.escalate).toBe(false);
    expect(a.matchedId).toBe('business-account-locked');
    expect(a.lang).toBe('en');
    expect(a.answer).toContain('Business Account locked');
    expect(a.answer).not.toMatch(/not fully sure|sure nahi/i);
  });
  it('matches msg failed even without screen context', () => {
    const a = answerHelp('Why the msg failed', {});
    expect(a.escalate).toBe(false);
    expect(a.matchedId).toBe('failed-message');
  });
});
