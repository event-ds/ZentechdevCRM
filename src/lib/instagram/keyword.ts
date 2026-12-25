import type {
  IgCommentRule,
  IgCommentRuleInput,
  KeywordMatchType,
} from './types';

/**
 * Comment-to-DM keyword matching. Pure, no I/O — unit-tested.
 *
 * Normalisation is deliberately forgiving because commenters type
 * keywords like "DATE", "date!", "  Date 🙏" or "#date": we lowercase,
 * strip punctuation/emoji/symbols, and collapse whitespace before
 * comparing. "exact" then means the whole (normalised) comment equals
 * the keyword — the classic "comment DATE" funnel — while "contains"
 * matches the keyword as a whole word/phrase anywhere in the comment
 * ("please send DATE details"), never as a substring of another word
 * ("update" must not trigger DATE).
 *
 * A rule may carry several keywords as one comma-separated list
 * ("DEMO, price, details") in the single `keyword` column — any one
 * of them triggers the rule. Single-keyword rules keep working
 * unchanged; matching is case-insensitive for every entry.
 */

export function normalizeCommentText(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      // Drop combining marks so "dáté" and "date" compare equal.
      .replace(/[\u0300-\u036f]/g, '')
      // Anything that is not a letter, number or whitespace becomes a
      // separator (punctuation, emoji, #, @, underscores…).
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Split a stored keyword field into its entries: comma-separated,
 * trimmed, empties dropped, duplicates removed case-insensitively
 * (first spelling wins, so "DEMO, demo" -> ["DEMO"]).
 */
export function parseKeywords(keyword: string): string[] {
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const part of keyword.split(',')) {
    const entry = part.trim();
    const normalised = normalizeCommentText(entry);
    if (!entry || !normalised || seen.has(normalised)) continue;
    seen.add(normalised);
    entries.push(entry);
  }
  return entries;
}

export function keywordMatches(
  commentText: string,
  keyword: string,
  matchType: KeywordMatchType
): boolean {
  // 'any': every comment triggers — words, emoji-only, anything.
  // Own-account/dedupe/rate guards live in the webhook handler.
  if (matchType === 'any') return true;
  const comment = normalizeCommentText(commentText);
  if (!comment) return false;
  // Any keyword in the comma-separated list may trigger the rule.
  return parseKeywords(keyword).some((entry) => {
    const needle = normalizeCommentText(entry);
    if (matchType === 'exact') return comment === needle;
    // Whole word/phrase containment on the normalised text.
    return ` ${comment} `.includes(` ${needle} `);
  });
}

/**
 * First active rule (in the order given — callers pass oldest first)
 * that applies to this comment: media scope must match (null media =
 * all posts) and the keyword must match. Returns null for no match.
 */
export function findMatchingRule(
  rules: readonly IgCommentRule[],
  comment: { text: string; mediaId: string | null }
): IgCommentRule | null {
  // Specificity first: a media/keyword rule must not be shadowed by
  // an older any-comment/all-posts rule. Stable within a tier.
  const specificity = (r: IgCommentRule) =>
    (r.mediaId ? 2 : 0) + (r.matchType === 'any' ? 0 : 1);
  const ordered = [...rules].sort(
    (a, b) => specificity(b) - specificity(a)
  );
  for (const rule of ordered) {
    if (!rule.isActive) continue;
    if (rule.mediaId && rule.mediaId !== comment.mediaId) continue;
    if (keywordMatches(comment.text, rule.keyword, rule.matchType)) {
      return rule;
    }
  }
  return null;
}

const MAX_KEYWORD_LENGTH = 64;
const MAX_KEYWORDS = 10;
const MAX_DM_LENGTH = 1000;
const MAX_PUBLIC_REPLY_LENGTH = 300;
const MAX_BUTTON_TITLE_LENGTH = 20;

function cleanString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function optionalString(
  value: unknown,
  max: number
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  const cleaned = cleanString(value, max);
  return cleaned ? { ok: true, value: cleaned } : { ok: false };
}

/**
 * Validate untrusted rule input (API body / form). Returns a short
 * error code the UI maps to a translated message; never echoes input.
 * Button title + URL must come as a pair, and the URL must be https.
 */
export function validateRuleInput(
  raw: unknown
): { ok: true; value: IgCommentRuleInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'invalid' };
  const body = raw as Record<string, unknown>;

  const matchType = body.matchType ?? 'exact';
  if (
    matchType !== 'exact' &&
    matchType !== 'contains' &&
    matchType !== 'any'
  ) {
    return { ok: false, error: 'match_type_invalid' };
  }

  // Keywords arrive as a comma-separated string ("DEMO, price,
  // details") or, from API clients, an array of strings. Stored
  // canonically as one comma-joined field. For matchType 'any'
  // (every comment triggers) no keyword is needed and any supplied
  // keyword is dropped, stored as ''.
  let keyword = '';
  if (matchType !== 'any') {
    const rawKeyword = Array.isArray(body.keyword)
      ? body.keyword
          .filter((entry): entry is string => typeof entry === 'string')
          .join(',')
      : body.keyword;
    if (typeof rawKeyword !== 'string' || !rawKeyword.trim()) {
      return { ok: false, error: 'keyword_required' };
    }
    const keywordEntries = rawKeyword
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (keywordEntries.length === 0) {
      return { ok: false, error: 'keyword_required' };
    }
    if (
      keywordEntries.some(
        (entry) =>
          entry.length > MAX_KEYWORD_LENGTH || !normalizeCommentText(entry)
      )
    ) {
      return { ok: false, error: 'keyword_invalid' };
    }
    const keywords = parseKeywords(rawKeyword);
    if (keywords.length > MAX_KEYWORDS) {
      return { ok: false, error: 'keyword_too_many' };
    }
    keyword = keywords.join(', ');
  }
  const privateDmText = cleanString(body.privateDmText, MAX_DM_LENGTH);
  if (!privateDmText) return { ok: false, error: 'dm_required' };

  const name =
    cleanString(body.name, 80) ??
    (matchType === 'any'
      ? 'Any comment'
      : `Comment "${keyword.toUpperCase()}"`.slice(0, 80));
  const mediaId = optionalString(body.mediaId, 64);
  const publicReplyText = optionalString(
    body.publicReplyText,
    MAX_PUBLIC_REPLY_LENGTH
  );
  const buttonTitle = optionalString(body.buttonTitle, MAX_BUTTON_TITLE_LENGTH);
  const buttonUrl = optionalString(body.buttonUrl, 2048);
  if (!mediaId.ok || !publicReplyText.ok || !buttonTitle.ok || !buttonUrl.ok) {
    return { ok: false, error: 'field_too_long' };
  }
  if (mediaId.value && !/^\d+$/.test(mediaId.value)) {
    return { ok: false, error: 'media_id_invalid' };
  }
  if (Boolean(buttonTitle.value) !== Boolean(buttonUrl.value)) {
    return { ok: false, error: 'button_pair_required' };
  }
  if (buttonUrl.value) {
    let url: URL;
    try {
      url = new URL(buttonUrl.value);
    } catch {
      return { ok: false, error: 'button_url_invalid' };
    }
    if (url.protocol !== 'https:') {
      return { ok: false, error: 'button_url_invalid' };
    }
  }

  return {
    ok: true,
    value: {
      name,
      keyword,
      matchType,
      mediaId: mediaId.value,
      publicReplyText: publicReplyText.value,
      privateDmText,
      buttonTitle: buttonTitle.value,
      buttonUrl: buttonUrl.value,
      isActive: body.isActive !== false,
    },
  };
}
