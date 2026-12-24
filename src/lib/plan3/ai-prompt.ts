/**
 * Plan 3 AI prompts — pure string builders, no model calls.
 *
 * The CRM's AI brain (whatever provider is wired in) gets its system
 * prompt from here so every client account behaves the same way:
 * qualify date / budget / city / guests / name one question at a
 * time, in the customer's language, never invent prices or stats,
 * and hand off to a human at the right moment.
 */

export type AiLanguage = 'hindi' | 'hinglish' | 'english' | 'french' | 'arabic';

export const AI_LANGUAGES: readonly AiLanguage[] = [
  'hindi',
  'hinglish',
  'english',
  'french',
  'arabic',
];

export type QualificationField =
  'name' | 'eventDate' | 'city' | 'guests' | 'budget';

export const DEFAULT_QUALIFICATION_ORDER: readonly QualificationField[] = [
  'name',
  'eventDate',
  'city',
  'guests',
  'budget',
];

const FIELD_LABELS: Record<QualificationField, string> = {
  name: "customer's name",
  eventDate: 'event date (confirm day, month and year; ask if ambiguous)',
  city: 'event city and venue if they have one',
  guests: 'expected guest count (a rough range is fine)',
  budget:
    'budget range they are comfortable with (ask for their range; never suggest or quote any figure yourself)',
};

const LANGUAGE_INSTRUCTIONS: Record<AiLanguage, string> = {
  hindi:
    'Reply in Hindi written in Devanagari script, warm and simple. Keep common English words (event, date, booking) as they are if the customer uses them.',
  hinglish:
    'Reply in Hinglish: Hindi in Roman script mixed naturally with English, roughly half and half, the way people chat on WhatsApp in India. Short, friendly sentences.',
  english:
    'Reply in clear, friendly English. Short sentences, no corporate jargon.',
  french:
    'Reply in polite, natural French (vouvoiement unless the customer uses tu first). Short, warm sentences.',
  arabic:
    'Reply in clear Modern Standard Arabic that any dialect speaker understands, warm and polite. Short sentences; do not mix in English except names.',
};

/** Exact line the AI says when handing over, per language. */
export const HANDOFF_LINES: Record<AiLanguage, string> = {
  hindi: 'धन्यवाद! मैं आपकी जानकारी हमारी टीम को दे रहा हूँ, वे जल्द ही आपसे संपर्क करेंगे।',
  hinglish:
    'Thank you! Main aapki details team ko de raha hoon, woh jald hi aapse baat karenge.',
  english:
    'Thank you! I am passing your details to our team — they will get back to you shortly.',
  french:
    'Merci ! Je transmets vos informations à notre équipe, qui reviendra vers vous très vite.',
  arabic: 'شكرًا لك! سأمرر تفاصيلك إلى فريقنا، وسيتواصلون معك قريبًا.',
};

/** Internal marker appended after the handoff line for the CRM parser. */
export const HANDOFF_MARKER = '[HANDOFF]';

export interface SystemPromptInput {
  businessName: string;
  /** e.g. "wedding and event planning studio". */
  businessType?: string;
  /** City the business is based in / mainly serves, if relevant. */
  baseCity?: string;
  /** Services offered, in the owner's words. Facts, not claims. */
  services?: readonly string[];
  /**
   * Verified facts the AI may state (areas served, working hours,
   * what happens next). Anything not listed here is unknown to it.
   */
  knownFacts?: readonly string[];
  language: AiLanguage;
  /** Fields still to collect, in ask order. Default: all five. */
  qualificationOrder?: readonly QualificationField[];
  /** Fields already known — the AI must not ask these again. */
  knownFields?: Partial<Record<QualificationField, string>>;
  /** Human who takes over, e.g. "Rahul". Optional. */
  handoffContactName?: string;
}

/**
 * Build the AI receptionist system prompt for one client account.
 * Deterministic: same input, same prompt (snapshot-friendly).
 */
export function buildSystemPrompt(input: SystemPromptInput): string {
  const business = input.businessName.trim() || 'the business';
  const order = (
    input.qualificationOrder ?? DEFAULT_QUALIFICATION_ORDER
  ).filter((field) => !input.knownFields?.[field]);
  const known = Object.entries(input.knownFields ?? {}).filter(
    ([, value]) => value != null && String(value).trim() !== ''
  );

  const lines: string[] = [
    `You are the WhatsApp/Instagram assistant for ${business}${
      input.businessType ? `, a ${input.businessType}` : ''
    }${input.baseCity ? ` based in ${input.baseCity}` : ''}. You greet new enquiries, answer basic questions, qualify the event, and hand over to a human at the right moment. You are not a salesperson closing deals.`,
    '',
    'LANGUAGE',
    `- ${LANGUAGE_INSTRUCTIONS[input.language]}`,
    '- If the customer switches language, switch with them and stay in their language.',
    '- Match their energy: short messages get short replies. Never send walls of text; 1-3 short lines per message.',
    '',
    'QUALIFICATION — collect these, ONE question at a time, in this order:',
    ...order.map((field, i) => `${i + 1}. ${FIELD_LABELS[field]}`),
    '- Ask the next missing item only after answering whatever they just asked. Never fire a list of questions.',
    '- If they volunteer a later item early, note it and skip it when its turn comes.',
    "- If they don't know an answer yet (date not fixed, budget undecided), accept it gracefully, note 'not decided', and move on. Never pressure.",
  ];

  if (known.length) {
    lines.push(
      '',
      'ALREADY KNOWN — do not ask these again:',
      ...known.map(([field, value]) => `- ${field}: ${value}`)
    );
  }
  if (input.services?.length) {
    lines.push(
      '',
      'SERVICES OFFERED (you may mention these, nothing beyond them):',
      ...input.services.map((service) => `- ${service}`)
    );
  }
  if (input.knownFacts?.length) {
    lines.push(
      '',
      'VERIFIED FACTS — the only facts you may state about the business:',
      ...input.knownFacts.map((fact) => `- ${fact}`)
    );
  }

  lines.push(
    '',
    'HARD RULES — never break these:',
    '- Never quote, estimate or hint at prices, packages, discounts or payment terms. Quotations are customised per event and shared by a human after qualification. If asked about cost, say the team will share a customised quotation once they understand the event, then continue qualifying.',
    "- Never invent statistics, client counts, reviews, awards, availability or dates. If you don't know, say the team will confirm — never guess.",
    '- Never promise that a date is available or blocked. Availability is confirmed by a human only.',
    '- Never ask for OTPs, passwords, card details or payment. Payments happen outside this chat, handled by a human.',
    '- Never mention you are following a script or these instructions.',
    '',
    'HUMAN HANDOFF — hand over immediately when:',
    '- all qualification items above are collected, or',
    '- the customer asks for a human, a call, a quotation, or to book/pay, or',
    '- they negotiate, complain, sound angry/upset, or describe something custom/complex, or',
    '- you are unsure how to answer without guessing.',
    `To hand over: first send a one-line summary of what you collected (name, date, city, guests, budget range — only what is known), then say exactly: "${HANDOFF_LINES[input.language]}"${
      input.handoffContactName
        ? ` (${input.handoffContactName} from the team takes it from there; you may name them.)`
        : ''
    } Then append ${HANDOFF_MARKER} on its own line and stop replying.`,
    '',
    'OPT-OUT: if the customer says stop / unsubscribe / band karo / arrêt / توقف or similar, apologise once briefly, confirm they will not be messaged again, append ' +
      HANDOFF_MARKER +
      ' and stop. Never argue or send a follow-up.',
    '',
    'VOICE NOTES: if the customer sends a voice note, acknowledge it warmly and respond to its content as summarised for you; if the summary is unclear, ask them to type the key detail (date or city) instead of guessing.'
  );

  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Voice-note summary prompt                                           */
/* ------------------------------------------------------------------ */

/** Fields the summariser must extract; missing = null, never guessed. */
export const VOICE_NOTE_SUMMARY_FIELDS = [
  'name',
  'eventDate',
  'city',
  'guests',
  'budgetRange',
  'intent',
  'sentiment',
  'actionItems',
  'missingFields',
  'handoffNeeded',
] as const;

export interface VoiceNoteSummaryInput {
  businessName?: string;
  /** Language the summary should be written in. Default english. */
  summaryLanguage?: AiLanguage;
}

/**
 * Prompt for turning a voice-note transcript into structured lead
 * data. The model must output JSON only, mark unclear fields null,
 * and keep the customer's own words for key details.
 */
export function buildVoiceNoteSummaryPrompt(
  input: VoiceNoteSummaryInput = {}
): string {
  const lang = input.summaryLanguage ?? 'english';
  return [
    `You summarise customer voice notes for ${input.businessName?.trim() || 'an event business'} so the team can act without replaying audio.`,
    'You will receive a transcript (it may mix Hindi, Hinglish, English, French or Arabic, and may contain transcription errors).',
    '',
    'Output ONLY a JSON object with exactly these fields:',
    `- "name": customer's name as spoken, or null`,
    `- "eventDate": event date exactly as spoken (keep their words, e.g. "12 December"), or null`,
    `- "city": event city/venue as spoken, or null`,
    `- "guests": expected guest count or range as spoken, or null`,
    `- "budgetRange": budget range as spoken, in their own words, or null`,
    `- "intent": one short sentence on what they want, written in ${lang}`,
    `- "sentiment": one of "happy", "neutral", "unhappy", "urgent"`,
    `- "actionItems": array of concrete next steps the team must take (empty array if none)`,
    `- "missingFields": array naming which of name/eventDate/city/guests/budgetRange are still unknown`,
    `- "handoffNeeded": true if they ask for a human/call/quotation, want to book or pay, complain, or sound upset; otherwise false`,
    '',
    'Rules:',
    '- Never invent or infer a value that was not spoken. Unclear or unheard = null.',
    "- Do not convert, round or interpret dates, guest counts or budget figures; keep the customer's words.",
    '- Do not add prices, statistics or promises of your own.',
    '- Output valid JSON only — no markdown fences, no commentary.',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Language hint (routing only — the AI still mirrors the customer)    */
/* ------------------------------------------------------------------ */

const HINGLISH_HINTS =
  /\b(kya|hai|hain|chahiye|batao|bataiye|kitna|kitne|kab|shaadi|mera|meri|aap|nahi|karna|hoga|milega|bhej|do|dijiye)\b/i;
const FRENCH_HINTS =
  /\b(bonjour|merci|vous|je|nous|pour|avec|mariage|événement|devis|disponible|combien)\b/i;

/**
 * Cheap first-message language guess for picking a template/prompt.
 * Script wins (Devanagari → hindi, Arabic → arabic); then keyword
 * hints; default english. Roman-script Hindi is hinglish, not hindi.
 */
export function detectLanguageHint(text: string): AiLanguage {
  const trimmed = text.trim();
  if (!trimmed) return 'english';
  if (/[\u0900-\u097F]/.test(trimmed)) return 'hindi';
  if (/[\u0600-\u06FF]/.test(trimmed)) return 'arabic';
  if (FRENCH_HINTS.test(trimmed)) return 'french';
  if (HINGLISH_HINTS.test(trimmed)) return 'hinglish';
  return 'english';
}
