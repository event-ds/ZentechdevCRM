import type {
  IgCommentRule,
  IgCommentRuleInput,
  KeywordMatchType,
} from "./types";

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
 */

export function normalizeCommentText(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      // Drop combining marks so "dáté" and "date" compare equal.
      .replace(/[\u0300-\u036f]/g, "")
      // Anything that is not a letter, number or whitespace becomes a
      // separator (punctuation, emoji, #, @, underscores…).
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function keywordMatches(
  commentText: string,
  keyword: string,
  matchType: KeywordMatchType
): boolean {
  const comment = normalizeCommentText(commentText);
  const needle = normalizeCommentText(keyword);
  if (!comment || !needle) return false;
  if (matchType === "exact") return comment === needle;
  // Whole word/phrase containment on the normalised text.
  return ` ${comment} `.includes(` ${needle} `);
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
  for (const rule of rules) {
    if (!rule.isActive) continue;
    if (rule.mediaId && rule.mediaId !== comment.mediaId) continue;
    if (keywordMatches(comment.text, rule.keyword, rule.matchType)) {
      return rule;
    }
  }
  return null;
}

const MAX_KEYWORD_LENGTH = 64;
const MAX_DM_LENGTH = 1000;
const MAX_PUBLIC_REPLY_LENGTH = 300;
const MAX_BUTTON_TITLE_LENGTH = 20;

function cleanString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function optionalString(
  value: unknown,
  max: number
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null || value === "") {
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
  if (!raw || typeof raw !== "object") return { ok: false, error: "invalid" };
  const body = raw as Record<string, unknown>;

  const keyword = cleanString(body.keyword, MAX_KEYWORD_LENGTH);
  if (!keyword || !normalizeCommentText(keyword)) {
    return { ok: false, error: "keyword_required" };
  }
  const privateDmText = cleanString(body.privateDmText, MAX_DM_LENGTH);
  if (!privateDmText) return { ok: false, error: "dm_required" };

  const matchType = body.matchType ?? "exact";
  if (matchType !== "exact" && matchType !== "contains") {
    return { ok: false, error: "match_type_invalid" };
  }

  const name =
    cleanString(body.name, 80) ?? `Comment "${keyword.toUpperCase()}"`;
  const mediaId = optionalString(body.mediaId, 64);
  const publicReplyText = optionalString(
    body.publicReplyText,
    MAX_PUBLIC_REPLY_LENGTH
  );
  const buttonTitle = optionalString(body.buttonTitle, MAX_BUTTON_TITLE_LENGTH);
  const buttonUrl = optionalString(body.buttonUrl, 2048);
  if (!mediaId.ok || !publicReplyText.ok || !buttonTitle.ok || !buttonUrl.ok) {
    return { ok: false, error: "field_too_long" };
  }
  if (mediaId.value && !/^\d+$/.test(mediaId.value)) {
    return { ok: false, error: "media_id_invalid" };
  }
  if (Boolean(buttonTitle.value) !== Boolean(buttonUrl.value)) {
    return { ok: false, error: "button_pair_required" };
  }
  if (buttonUrl.value) {
    let url: URL;
    try {
      url = new URL(buttonUrl.value);
    } catch {
      return { ok: false, error: "button_url_invalid" };
    }
    if (url.protocol !== "https:") {
      return { ok: false, error: "button_url_invalid" };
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
