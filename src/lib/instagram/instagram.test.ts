import crypto from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_INSTAGRAM_CONFIG_ID,
  IG_GRAPH_BASE,
  INSTAGRAM_SCOPES,
  buildInstagramOAuthUrl,
  cleanMetaId,
  parseAppSecretCandidates,
  sanitizeGraphMessage,
  resolveInstagramConfigId,
  selectAssignedInstagramAccount,
  buildPrivateReplyPayload,
  cleanIgLabel,
  igContactDisplayName,
  parseIgContactProfile,
  buildTextMessagePayload,
  isAuthorizationCodeUsedError,
  isRecentlySynced,
  isWindowOpen,
  statesMatch,
  windowExpiryFrom,
} from './graph';
import {
  findMatchingRule,
  keywordMatches,
  normalizeCommentText,
  parseKeywords,
  validateRuleInput,
} from './keyword';
import type { IgCommentRule } from './types';
import {
  dedupeKey,
  parseInstagramWebhook,
  verifyInstagramSignature,
} from './webhook';

describe('buildInstagramOAuthUrl (Unified Login)', () => {
  it('uses Facebook dialog with config_id and no scope parameter', () => {
    const url = new URL(
      buildInstagramOAuthUrl({
        appId: '1152921797711776',
        configId: '1922487092084567',
        redirectUri: 'https://crm.example.com/api/instagram/callback',
        state: 'abc',
      })
    );
    expect(url.origin + url.pathname).toBe(
      'https://www.facebook.com/dialog/oauth'
    );
    expect(url.searchParams.get('client_id')).toBe('1152921797711776');
    expect(url.searchParams.get('config_id')).toBe('1922487092084567');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('prompt')).toBe('login');
    expect(url.searchParams.get('scope')).toBeNull();
    expect(url.searchParams.get('state')).toBe('abc');
  });

  it('config id falls back to the WA CRM configuration', () => {
    expect(resolveInstagramConfigId(undefined)).toBe(
      DEFAULT_INSTAGRAM_CONFIG_ID
    );
    expect(resolveInstagramConfigId('  ')).toBe(DEFAULT_INSTAGRAM_CONFIG_ID);
    expect(resolveInstagramConfigId('999')).toBe('999');
  });

  it('graph host is graph.facebook.com with Unified permissions', () => {
    expect(IG_GRAPH_BASE).toMatch(/^https:\/\/graph\.facebook\.com\//);
    expect(INSTAGRAM_SCOPES).toEqual([
      'instagram_basic',
      'instagram_manage_messages',
      'instagram_manage_comments',
    ]);
  });

  it('assigned account selection never guesses between several', () => {
    const a = { id: '1', username: 'one' };
    const b = { id: '2', username: 'two' };
    expect(selectAssignedInstagramAccount([a])).toEqual(a);
    expect(selectAssignedInstagramAccount([a, b])).toBeNull();
    expect(selectAssignedInstagramAccount([a, b], '2')).toEqual(b);
    expect(selectAssignedInstagramAccount([], '2')).toBeNull();
  });
});

describe('statesMatch', () => {
  it('accepts equal states and rejects mismatches', () => {
    expect(statesMatch('secret-state', 'secret-state')).toBe(true);
    expect(statesMatch('secret-state', 'secret-statf')).toBe(false);
    expect(statesMatch(undefined, 'x')).toBe(false);
    expect(statesMatch('x', null)).toBe(false);
  });
});

describe('keyword matching', () => {
  it('normalises case, punctuation, emoji and accents', () => {
    expect(normalizeCommentText('  DÁTE!! 🙏 #date ')).toBe('date date');
    expect(normalizeCommentText('')).toBe('');
  });

  it('exact matches the whole comment only', () => {
    expect(keywordMatches('DATE', 'date', 'exact')).toBe(true);
    expect(keywordMatches('date!', 'DATE', 'exact')).toBe(true);
    expect(keywordMatches('please send DATE', 'date', 'exact')).toBe(false);
  });

  it('contains matches whole words, never substrings', () => {
    expect(keywordMatches('please send DATE details', 'date', 'contains')).toBe(
      true
    );
    expect(keywordMatches('update please', 'date', 'contains')).toBe(false);
    expect(keywordMatches('book demo now', 'book demo', 'contains')).toBe(true);
    expect(keywordMatches('', 'date', 'contains')).toBe(false);
    expect(keywordMatches('date', '!!!', 'contains')).toBe(false);
  });

  it('comma-separated keywords: any entry triggers, case-insensitive', () => {
    const list = 'DEMO, price, details';
    expect(parseKeywords(list)).toEqual(['DEMO', 'price', 'details']);
    expect(parseKeywords('DEMO, demo, , Price ')).toEqual(['DEMO', 'Price']);
    expect(parseKeywords('')).toEqual([]);
    // contains: keyword anywhere as a whole word, any casing
    expect(keywordMatches('demo', list, 'contains')).toBe(true);
    expect(keywordMatches('Price please 🙏', list, 'contains')).toBe(true);
    expect(keywordMatches('DETAILS bhejo', list, 'contains')).toBe(true);
    expect(keywordMatches('demo chahiye', list, 'contains')).toBe(true);
    expect(keywordMatches('nice reel!', list, 'contains')).toBe(false);
    expect(keywordMatches('priceless work', list, 'contains')).toBe(false);
    // exact: whole comment must equal one entry
    expect(keywordMatches('Price!', list, 'exact')).toBe(true);
    expect(keywordMatches('price please', list, 'exact')).toBe(false);
  });

  it("'any' matches every comment, keyword or not", () => {
    expect(keywordMatches('nice reel!', '', 'any')).toBe(true);
    expect(keywordMatches('🔥🔥', '', 'any')).toBe(true);
    expect(keywordMatches('anything at all', 'DEMO', 'any')).toBe(true);
    expect(keywordMatches('', '', 'any')).toBe(true);
  });

  it('findMatchingRule respects active flag and media scope', () => {
    const base: IgCommentRule = {
      id: 'r1',
      name: 'DATE',
      keyword: 'DATE',
      matchType: 'exact',
      mediaId: null,
      publicReplyText: null,
      privateDmText: 'hi',
      buttonTitle: null,
      buttonUrl: null,
      isActive: true,
      createdAt: '',
      updatedAt: '',
    };
    const scoped = { ...base, id: 'r2', mediaId: '999' };
    const inactive = { ...base, id: 'r3', isActive: false };
    expect(
      findMatchingRule([inactive, scoped, base], {
        text: 'date',
        mediaId: '111',
      })?.id
    ).toBe('r1');
    expect(
      findMatchingRule([scoped], { text: 'date', mediaId: '999' })?.id
    ).toBe('r2');
    expect(
      findMatchingRule([scoped], { text: 'date', mediaId: null })
    ).toBeNull();
    expect(
      findMatchingRule([base], { text: 'hello', mediaId: null })
    ).toBeNull();
    const anyRule = {
      ...base,
      id: 'r4',
      keyword: '',
      matchType: 'any' as const,
    };
    expect(
      findMatchingRule([anyRule], { text: 'great work!', mediaId: '111' })?.id
    ).toBe('r4');
    expect(
      findMatchingRule([{ ...anyRule, isActive: false }], {
        text: 'great work!',
        mediaId: null,
      })
    ).toBeNull();
    // Specificity: older any/all rule must not shadow keyword/media rules.
    expect(
      findMatchingRule([anyRule, base], { text: 'date', mediaId: '111' })?.id
    ).toBe('r1');
    expect(
      findMatchingRule([anyRule, base, scoped], {
        text: 'date',
        mediaId: '999',
      })?.id
    ).toBe('r2');
    expect(
      findMatchingRule([anyRule, base], { text: 'nice!', mediaId: '111' })?.id
    ).toBe('r4');
  });
});

describe('validateRuleInput', () => {
  it('accepts a minimal rule and defaults name/match/active', () => {
    const result = validateRuleInput({ keyword: 'DATE', privateDmText: 'Hi!' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.matchType).toBe('exact');
      expect(result.value.isActive).toBe(true);
      expect(result.value.mediaId).toBeNull();
    }
  });

  it('canonicalises a keyword list and accepts an array form', () => {
    const fromString = validateRuleInput({
      keyword: 'DEMO, price,details, demo',
      privateDmText: 'Hi!',
    });
    expect(fromString.ok).toBe(true);
    if (fromString.ok) {
      expect(fromString.value.keyword).toBe('DEMO, price, details');
    }
    const fromArray = validateRuleInput({
      keyword: ['DEMO', 'price'],
      privateDmText: 'Hi!',
    });
    expect(fromArray.ok).toBe(true);
    if (fromArray.ok) expect(fromArray.value.keyword).toBe('DEMO, price');
  });

  it('rejects empty/invalid/over-long keyword lists', () => {
    expect(validateRuleInput({ keyword: ' , ,', privateDmText: 'x' })).toEqual({
      ok: false,
      error: 'keyword_required',
    });
    expect(
      validateRuleInput({ keyword: 'DEMO, !!!', privateDmText: 'x' })
    ).toEqual({ ok: false, error: 'keyword_invalid' });
    expect(
      validateRuleInput({
        keyword: Array.from({ length: 11 }, (_, i) => `k${i}`).join(','),
        privateDmText: 'x',
      })
    ).toEqual({ ok: false, error: 'keyword_too_many' });
  });

  it('accepts the ZenTechDev @dev.zentech all-posts rule payload', () => {
    const result = validateRuleInput({
      name: 'DEMO / price / details — all posts (@dev.zentech)',
      keyword: 'DEMO, price, details',
      matchType: 'contains',
      mediaId: null,
      publicReplyText: 'Sent you a DM! Check your inbox 📩',
      privateDmText:
        'Hi! 👋 ZenTechDev ke AI booking system ka demo dekhne ke liye neeche button tap karo — WhatsApp par seedha demo start ho jayega: https://wa.me/917424354909?text=Hi%20ZenTechDev%2C%20mujhe%20AI%20booking%20system%20ka%20DEMO%20chahiye',
      buttonTitle: 'WhatsApp Demo',
      buttonUrl:
        'https://wa.me/917424354909?text=Hi%20ZenTechDev%2C%20mujhe%20AI%20booking%20system%20ka%20DEMO%20chahiye',
      isActive: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.mediaId).toBeNull();
      expect(result.value.keyword).toBe('DEMO, price, details');
    }
  });

  it("accepts an 'any comment' rule with no keyword", () => {
    const result = validateRuleInput({
      name: 'Any comment — all posts (@dev.zentech)',
      keyword: '',
      matchType: 'any',
      mediaId: null,
      publicReplyText: 'Sent you a DM! Check your inbox 📩',
      privateDmText: 'Hi!',
      isActive: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.keyword).toBe('');
      expect(result.value.matchType).toBe('any');
    }
    // Keyword omitted entirely, and a supplied keyword is dropped.
    const omitted = validateRuleInput({
      matchType: 'any',
      privateDmText: 'Hi!',
    });
    expect(omitted.ok).toBe(true);
    if (omitted.ok) expect(omitted.value.name).toBe('Any comment');
    const dropped = validateRuleInput({
      keyword: 'DEMO',
      matchType: 'any',
      privateDmText: 'Hi!',
    });
    expect(dropped.ok).toBe(true);
    if (dropped.ok) expect(dropped.value.keyword).toBe('');
    // Keyword modes still require a keyword.
    expect(
      validateRuleInput({
        keyword: '',
        matchType: 'contains',
        privateDmText: 'x',
      })
    ).toEqual({ ok: false, error: 'keyword_required' });
  });

  it('rejects missing keyword/DM, bad media id, unpaired or non-https button', () => {
    expect(validateRuleInput({ privateDmText: 'x' }).ok).toBe(false);
    expect(validateRuleInput({ keyword: 'DATE' }).ok).toBe(false);
    expect(
      validateRuleInput({ keyword: 'DATE', privateDmText: 'x', mediaId: 'abc' })
        .ok
    ).toBe(false);
    expect(
      validateRuleInput({
        keyword: 'DATE',
        privateDmText: 'x',
        buttonTitle: 'Open',
      }).ok
    ).toBe(false);
    expect(
      validateRuleInput({
        keyword: 'DATE',
        privateDmText: 'x',
        buttonTitle: 'Open',
        buttonUrl: 'http://example.com',
      }).ok
    ).toBe(false);
    expect(validateRuleInput(null).ok).toBe(false);
  });
});

describe('send payloads', () => {
  it('private reply is addressed by comment_id', () => {
    expect(buildPrivateReplyPayload('c_123', 'Details bhej diye!')).toEqual({
      recipient: { comment_id: 'c_123' },
      message: { text: 'Details bhej diye!' },
    });
  });

  it('button variant uses a web_url button template', () => {
    const payload = buildPrivateReplyPayload('c_123', 'Hi', {
      title: 'WhatsApp',
      url: 'https://example.com/wa',
    });
    expect(payload.recipient).toEqual({ comment_id: 'c_123' });
    expect(payload.message).toMatchObject({
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          buttons: [{ type: 'web_url', url: 'https://example.com/wa' }],
        },
      },
    });
  });

  it('DM reply is addressed by recipient id', () => {
    expect(buildTextMessagePayload('igsid_1', 'Hello')).toEqual({
      recipient: { id: 'igsid_1' },
      message: { text: 'Hello' },
    });
  });
});

describe('24h window', () => {
  it('opens for exactly 24 hours from inbound', () => {
    const at = new Date('2026-12-23T10:00:00Z');
    const expiry = windowExpiryFrom(at);
    expect(expiry).toBe('2026-12-24T10:00:00.000Z');
    expect(isWindowOpen(expiry, new Date('2026-12-24T09:59:00Z'))).toBe(true);
    expect(isWindowOpen(expiry, new Date('2026-12-24T10:00:01Z'))).toBe(false);
    expect(isWindowOpen(null)).toBe(false);
  });
});

describe('webhook parsing', () => {
  const payload = {
    object: 'instagram',
    entry: [
      {
        id: '17841400008460056',
        messaging: [
          {
            sender: { id: 'igsid_1' },
            recipient: { id: '17841400008460056' },
            timestamp: 1766500000000,
            message: { mid: 'mid_1', text: 'Hi, date available hai?' },
          },
          {
            sender: { id: '17841400008460056' },
            recipient: { id: 'igsid_1' },
            timestamp: 1766500001000,
            message: { mid: 'mid_echo', text: 'our reply', is_echo: true },
          },
        ],
        changes: [
          {
            field: 'comments',
            value: {
              id: 'comment_1',
              text: 'DATE',
              from: { id: 'igsid_2', username: 'bride.to.be' },
              media: { id: 'media_9' },
            },
          },
          { field: 'mentions', value: { id: 'mention_1' } },
        ],
      },
    ],
  };

  it('parses DMs (flagging echoes) and comments, ignores other fields', () => {
    const events = parseInstagramWebhook(payload);
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({
      kind: 'message',
      mid: 'mid_1',
      isEcho: false,
    });
    expect(events[1]).toMatchObject({ kind: 'message', isEcho: true });
    expect(events[2]).toMatchObject({
      kind: 'comment',
      commentId: 'comment_1',
      mediaId: 'media_9',
      commenterUsername: 'bride.to.be',
    });
  });

  it('dedupe keys are stable per message/comment', () => {
    const events = parseInstagramWebhook(payload);
    expect(dedupeKey(events[0])).toBe('mid:mid_1');
    expect(dedupeKey(events[2])).toBe('comment:comment_1');
    // Redelivery parses to the same key.
    expect(dedupeKey(parseInstagramWebhook(payload)[0])).toBe('mid:mid_1');
  });

  it('rejects non-Instagram or malformed payloads without throwing', () => {
    expect(parseInstagramWebhook(null)).toEqual([]);
    expect(parseInstagramWebhook({ object: 'page', entry: [] })).toEqual([]);
    expect(parseInstagramWebhook({ object: 'instagram' })).toEqual([]);
  });
});

describe('signature verification', () => {
  const secret = '0123456789abcdef0123456789abcdef';
  const body = JSON.stringify({ object: 'instagram', entry: [] });
  const sign = (s: string) =>
    'sha256=' + crypto.createHmac('sha256', s).update(body).digest('hex');

  it('accepts a signature from any configured secret (list pattern)', () => {
    expect(verifyInstagramSignature(body, sign(secret), [secret])).toBe(true);
    expect(
      verifyInstagramSignature(body, sign(secret), ['other-secret', secret])
    ).toBe(true);
  });

  it('fails closed on wrong secret, tampered body, missing header/secret', () => {
    expect(verifyInstagramSignature(body, sign('wrong'), [secret])).toBe(false);
    expect(verifyInstagramSignature(body + ' ', sign(secret), [secret])).toBe(
      false
    );
    expect(verifyInstagramSignature(body, null, [secret])).toBe(false);
    expect(verifyInstagramSignature(body, 'sha1=abc', [secret])).toBe(false);
    expect(verifyInstagramSignature(body, sign(secret), [])).toBe(false);
  });
});

describe('env parsing + diagnostics', () => {
  it('cleanMetaId strips quotes/newlines/labels', () => {
    expect(cleanMetaId('"1152921797711776"\n')).toBe('1152921797711776');
    expect(cleanMetaId('META_APP_ID=1152921797711776')).toBe(
      '1152921797711776'
    );
    expect(cleanMetaId('')).toBeUndefined();
  });
  it('secret candidates: quoted, comma list, EAA token ignored', () => {
    const a = 'a'.repeat(32),
      b = '0123456789abcdef'.repeat(2);
    expect(parseAppSecretCandidates(`"${a}"`)).toEqual([a]);
    expect(parseAppSecretCandidates(`${a}, ${b}`)).toEqual([a, b]);
    expect(parseAppSecretCandidates(`EAA${'x'.repeat(80)}`)).toEqual([]);
    expect(parseAppSecretCandidates(`\n${a}\n`)).toEqual([a]);
  });
  it('duplicate callback: code-used detection + recent sync window', () => {
    expect(isAuthorizationCodeUsedError('token_code_used')).toBe(true);
    expect(
      isAuthorizationCodeUsedError(
        'token_graph_100_36009_this_authorization_code_has_been_used'
      )
    ).toBe(true);
    expect(isAuthorizationCodeUsedError('token_graph_1')).toBe(false);
    const now = Date.parse('2026-12-24T02:15:30Z');
    expect(isRecentlySynced('2026-12-24T02:15:27Z', now)).toBe(true);
    expect(isRecentlySynced('2026-12-24T01:00:00Z', now)).toBe(false);
    expect(isRecentlySynced(null, now)).toBe(false);
    expect(isRecentlySynced('not-a-date', now)).toBe(false);
  });
  it('sanitizeGraphMessage keeps words, drops tokens/digits', () => {
    expect(sanitizeGraphMessage('Error validating client secret.')).toBe(
      'error_validating_client_secret'
    );
    expect(
      sanitizeGraphMessage(
        'bad 12345678901234567890 token abcdefghijklmnopqrstuvwx'
      )
    ).not.toMatch(/\d/);
  });
});

describe('contact display name (never numeric IGSID)', () => {
  it('prefers @username, then name, then neutral label', () => {
    expect(
      igContactDisplayName({ username: 'bride.to.be', name: 'Asha' })
    ).toBe('@bride.to.be');
    expect(igContactDisplayName({ username: null, name: 'Asha Verma' })).toBe(
      'Asha Verma'
    );
    expect(igContactDisplayName({ username: null, name: null })).toBe(
      'Instagram user'
    );
  });
  it('numeric-only username/name are treated as missing', () => {
    expect(cleanIgLabel('17841400008460056')).toBeNull();
    expect(
      igContactDisplayName({ username: '123456789', name: '987654321' })
    ).toBe('Instagram user');
    expect(cleanIgLabel('@dev.zentech')).toBe('dev.zentech');
  });
  it('parses Graph contact profile, rejects non-https photo', () => {
    expect(
      parseIgContactProfile({
        username: 'x.y',
        name: 'X Y',
        profile_pic: 'https://scontent.cdninstagram.com/a.jpg',
      })
    ).toEqual({
      username: 'x.y',
      name: 'X Y',
      profilePic: 'https://scontent.cdninstagram.com/a.jpg',
    });
    expect(
      parseIgContactProfile({
        username: '123',
        profile_pic: 'http://evil.example/a.jpg',
      })
    ).toEqual({ username: null, name: null, profilePic: null });
  });
});
