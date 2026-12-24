import { describe, expect, it } from 'vitest';
import {
  AI_LANGUAGES,
  HANDOFF_LINES,
  HANDOFF_MARKER,
  VOICE_NOTE_SUMMARY_FIELDS,
  buildSystemPrompt,
  buildVoiceNoteSummaryPrompt,
  detectLanguageHint,
  type AiLanguage,
} from './ai-prompt';

const base = { businessName: 'Flourish Events', language: 'english' as const };

describe('buildSystemPrompt', () => {
  it('qualifies name/date/city/guests/budget, one question at a time', () => {
    const prompt = buildSystemPrompt(base);
    for (const field of ['name', 'event date', 'city', 'guest', 'budget']) {
      expect(prompt.toLowerCase()).toContain(field);
    }
    expect(prompt).toContain('ONE question at a time');
  });

  it('bans invented prices, stats and availability promises', () => {
    const prompt = buildSystemPrompt(base);
    expect(prompt).toMatch(/Never quote.*prices/);
    expect(prompt).toMatch(/Never invent statistics/);
    expect(prompt).toMatch(/Never promise that a date is available/);
    expect(prompt).toMatch(/Never ask for OTPs/);
  });

  it('includes human-handoff triggers, exact line and marker', () => {
    const prompt = buildSystemPrompt({ ...base, handoffContactName: 'Rahul' });
    expect(prompt).toContain('HUMAN HANDOFF');
    expect(prompt).toContain(HANDOFF_LINES.english);
    expect(prompt).toContain(HANDOFF_MARKER);
    expect(prompt).toContain('Rahul');
    expect(prompt).toMatch(/negotiate, complain/);
  });

  it('every language gets its own instruction and handoff line', () => {
    const seen = new Set<string>();
    for (const language of AI_LANGUAGES) {
      const prompt = buildSystemPrompt({ businessName: 'Studio', language });
      expect(prompt).toContain(HANDOFF_LINES[language]);
      seen.add(HANDOFF_LINES[language]);
    }
    expect(seen.size).toBe(AI_LANGUAGES.length);
    expect(buildSystemPrompt({ ...base, language: 'hindi' })).toMatch(
      /Devanagari/
    );
    expect(buildSystemPrompt({ ...base, language: 'hinglish' })).toMatch(
      /Hinglish/
    );
    expect(buildSystemPrompt({ ...base, language: 'french' })).toMatch(
      /French/
    );
    expect(buildSystemPrompt({ ...base, language: 'arabic' })).toMatch(
      /Arabic/
    );
  });

  it('mirrors language switches and respects opt-out', () => {
    const prompt = buildSystemPrompt({ ...base, language: 'hinglish' });
    expect(prompt).toMatch(/switches language, switch with them/);
    expect(prompt).toMatch(/OPT-OUT/);
    expect(prompt).toContain('band karo');
  });

  it('known fields are not re-asked; services/facts are fenced', () => {
    const prompt = buildSystemPrompt({
      ...base,
      knownFields: { name: 'Asha', city: 'Indore' },
      services: ['Wedding planning', 'Decor'],
      knownFacts: ['Serves Indore and Ujjain', 'Open 10am-8pm'],
    });
    expect(prompt).toContain('ALREADY KNOWN');
    expect(prompt).toContain('name: Asha');
    // name/city drop out of the numbered ask list
    const askSection = prompt.split('QUALIFICATION')[1].split('ALREADY')[0];
    expect(askSection).not.toContain("customer's name");
    expect(askSection).toContain('event date');
    expect(prompt).toContain('nothing beyond them');
    expect(prompt).toContain('only facts you may state');
  });

  it('custom qualification order is honoured', () => {
    const prompt = buildSystemPrompt({
      ...base,
      qualificationOrder: ['eventDate', 'budget'],
    });
    const askSection = prompt.split('QUALIFICATION')[1].split('HARD RULES')[0];
    expect(askSection.indexOf('event date')).toBeLessThan(
      askSection.indexOf('budget')
    );
    expect(askSection).not.toContain('guest count');
  });

  it('is deterministic and contains no pricing figures', () => {
    const input = { ...base, language: 'french' as AiLanguage };
    expect(buildSystemPrompt(input)).toBe(buildSystemPrompt(input));
    expect(buildSystemPrompt(base)).not.toMatch(/[₹€$£]\s?\d/);
  });
});

describe('buildVoiceNoteSummaryPrompt', () => {
  it('demands JSON with every summary field, nulls over guesses', () => {
    const prompt = buildVoiceNoteSummaryPrompt({ businessName: 'Flourish' });
    for (const field of VOICE_NOTE_SUMMARY_FIELDS) {
      expect(prompt).toContain(`"${field}"`);
    }
    expect(prompt).toMatch(/ONLY a JSON object/);
    expect(prompt).toMatch(/Never invent/);
    expect(prompt).toMatch(/Unclear or unheard = null/);
    expect(prompt).toContain('Flourish');
  });

  it('keeps customer words for date/budget and flags handoff cases', () => {
    const prompt = buildVoiceNoteSummaryPrompt({ summaryLanguage: 'hinglish' });
    expect(prompt).toMatch(/keep the customer's words/);
    expect(prompt).toMatch(/handoffNeeded.*true if/);
    expect(prompt).toContain('hinglish');
  });
});

describe('detectLanguageHint', () => {
  it('script wins: Devanagari → hindi, Arabic → arabic', () => {
    expect(detectLanguageHint('मुझे शादी के लिए बुकिंग चाहिए')).toBe('hindi');
    expect(detectLanguageHint('مرحبًا، أريد حجز قاعة')).toBe('arabic');
  });

  it('keyword hints: hinglish and french, english by default', () => {
    expect(detectLanguageHint('shaadi ke liye date chahiye, bataiye')).toBe(
      'hinglish'
    );
    expect(
      detectLanguageHint('Bonjour, je cherche un devis pour un mariage')
    ).toBe('french');
    expect(detectLanguageHint('Hello, I need a venue for December')).toBe(
      'english'
    );
    expect(detectLanguageHint('')).toBe('english');
  });
});
