/**
 * Plan 3 automation — pure decision logic.
 *
 * Follow-up sequences, hot-lead alerts, review/referral asks,
 * reactivation segmentation and the ROI funnel. No I/O, no clock
 * reads, no sending: every function takes `now` (epoch ms or Date)
 * from the caller so the CRM engine / cron stays in charge of
 * persistence and delivery, and every rule here is unit-testable.
 *
 * Message templates deliberately contain NO pricing, currency
 * symbols or figures — quotations are customised per client and
 * shared by a human (see ai-prompt.ts for the same rule).
 */

export type AutomationLanguage = 'hinglish' | 'english' | 'french' | 'arabic';

export type LeadStatus =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'quote_sent'
  | 'booked'
  | 'won'
  | 'lost'
  | 'disqualified'
  | 'nurture';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function toMs(value: number | Date): number {
  return value instanceof Date ? value.getTime() : value;
}

/* ------------------------------------------------------------------ */
/* Follow-up sequences                                                 */
/* ------------------------------------------------------------------ */

export type SequenceId = 'no_reply' | 'quote_chase' | 'no_show' | 'nurture';

export interface SequenceStep {
  /** Stable id, e.g. "no_reply_1h". Persist this once sent. */
  id: string;
  sequence: SequenceId;
  /** Offset from the sequence anchor (see SEQUENCE_ANCHORS). */
  offsetMs: number;
  templateKey: TemplateKey;
}

export interface SequenceDefinition {
  id: SequenceId;
  /** What the anchor timestamp means for this sequence. */
  anchor: string;
  steps: readonly SequenceStep[];
  /**
   * Statuses that stop this sequence. `lost`/`disqualified` stop the
   * short sequences but NOT nurture — a lost lead is exactly who a
   * 30/60/90-day nurture is for. `booked`/`won` stop everything
   * here; post-event asks live in decideReviewReferralAsk().
   */
  stoppedByStatuses: readonly LeadStatus[];
}

function steps(
  sequence: SequenceId,
  defs: ReadonlyArray<readonly [string, number, TemplateKey]>
): SequenceStep[] {
  return defs.map(([suffix, offsetMs, templateKey]) => ({
    id: `${sequence}_${suffix}`,
    sequence,
    offsetMs,
    templateKey,
  }));
}

export const SEQUENCES: Readonly<Record<SequenceId, SequenceDefinition>> = {
  no_reply: {
    id: 'no_reply',
    anchor: 'last outbound message the lead has not replied to',
    stoppedByStatuses: ['booked', 'won', 'lost', 'disqualified'],
    steps: steps('no_reply', [
      ['1h', 1 * HOUR_MS, 'no_reply_1h'],
      ['1d', 1 * DAY_MS, 'no_reply_1d'],
      ['3d', 3 * DAY_MS, 'no_reply_3d'],
    ]),
  },
  quote_chase: {
    id: 'quote_chase',
    anchor: 'when the quotation was sent',
    stoppedByStatuses: ['booked', 'won', 'lost', 'disqualified'],
    steps: steps('quote_chase', [
      ['1d', 1 * DAY_MS, 'quote_chase_1d'],
      ['3d', 3 * DAY_MS, 'quote_chase_3d'],
      ['7d', 7 * DAY_MS, 'quote_chase_7d'],
    ]),
  },
  no_show: {
    id: 'no_show',
    anchor: 'the missed call/meeting time',
    stoppedByStatuses: ['booked', 'won', 'lost', 'disqualified'],
    steps: steps('no_show', [
      ['30m', 30 * 60 * 1000, 'no_show_30m'],
      ['1d', 1 * DAY_MS, 'no_show_1d'],
      ['3d', 3 * DAY_MS, 'no_show_3d'],
    ]),
  },
  nurture: {
    id: 'nurture',
    anchor: 'when the lead went quiet / was parked for later',
    stoppedByStatuses: ['booked', 'won'],
    steps: steps('nurture', [
      ['30d', 30 * DAY_MS, 'nurture_30d'],
      ['60d', 60 * DAY_MS, 'nurture_60d'],
      ['90d', 90 * DAY_MS, 'nurture_90d'],
    ]),
  },
};

export type TemplateKey =
  | 'no_reply_1h'
  | 'no_reply_1d'
  | 'no_reply_3d'
  | 'quote_chase_1d'
  | 'quote_chase_3d'
  | 'quote_chase_7d'
  | 'no_show_30m'
  | 'no_show_1d'
  | 'no_show_3d'
  | 'nurture_30d'
  | 'nurture_60d'
  | 'nurture_90d'
  | 'review_ask'
  | 'referral_ask'
  | 'satisfaction_check'
  | 'private_feedback_ask';

/**
 * Placeholders: {{name}} {{businessName}} {{eventDate}} {{city}}.
 * Unknown/missing placeholders are stripped by renderTemplate().
 * No pricing or figures in any template, by design.
 */
export const MESSAGE_TEMPLATES: Readonly<
  Record<TemplateKey, Readonly<Record<AutomationLanguage, string>>>
> = {
  no_reply_1h: {
    hinglish:
      'Hi {{name}}, main {{businessName}} se. Aapke event ke baare mein bas ek chhota sa sawal tha — event ki date aur city bata dijiye, phir main aapko sahi options bhej deta hoon.',
    english:
      'Hi {{name}}, this is {{businessName}}. Just one quick question about your event — could you share the event date and city? Then I can send you the right options.',
    french:
      'Bonjour {{name}}, ici {{businessName}}. Une petite question sur votre événement : pouvez-vous me donner la date et la ville ? Je vous enverrai ensuite les options adaptées.',
    arabic:
      'مرحبًا {{name}}، معك {{businessName}}. سؤال سريع عن مناسبتك: هل يمكنك مشاركة تاريخ المناسبة والمدينة؟ بعدها أرسل لك الخيارات المناسبة.',
  },
  no_reply_1d: {
    hinglish:
      'Hi {{name}}, kal wala message shayad miss ho gaya hoga. {{eventDate}} ke liye dates jaldi fill hoti hain — kya main aapke liye availability check kar loon?',
    english:
      'Hi {{name}}, my last message may have been missed. Dates around {{eventDate}} fill up quickly — shall I check availability for you?',
    french:
      'Bonjour {{name}}, mon dernier message est peut-être passé inaperçu. Les dates autour du {{eventDate}} se remplissent vite — je vérifie la disponibilité pour vous ?',
    arabic:
      'مرحبًا {{name}}، ربما فاتتك رسالتي السابقة. التواريخ حول {{eventDate}} تُحجز بسرعة — هل أتحقق من التوفر لك؟',
  },
  no_reply_3d: {
    hinglish:
      "Hi {{name}}, last follow-up from my side. Agar event plan abhi bhi on hai toh bas 'yes' reply kar dijiye, main details bhej dunga. Agar nahi, toh koi baat nahi — bas bata dijiye.",
    english:
      "Hi {{name}}, last follow-up from my side. If the event is still on, just reply 'yes' and I will send the details. If not, no worries — just let me know.",
    french:
      "Bonjour {{name}}, dernier message de ma part. Si l'événement est toujours prévu, répondez simplement « oui » et je vous envoie les détails. Sinon, aucun souci, dites-le-moi.",
    arabic:
      'مرحبًا {{name}}، هذه آخر متابعة مني. إذا كانت المناسبة ما زالت قائمة، رد بـ«نعم» وسأرسل التفاصيل. وإذا لا، فلا مشكلة — فقط أخبرني.',
  },
  quote_chase_1d: {
    hinglish:
      'Hi {{name}}, quotation mil gaya hoga. Koi cheez add ya change karni ho toh bataiye, main usi hisaab se revise kar dunga. Date lock karne ke liye bas confirm kar dijiye.',
    english:
      'Hi {{name}}, you should have received the quotation. If you would like anything added or changed, tell me and I will revise it. To lock the date, just confirm.',
    french:
      'Bonjour {{name}}, vous avez dû recevoir le devis. Si vous souhaitez ajouter ou modifier quelque chose, dites-le-moi et je le réviserai. Pour bloquer la date, confirmez simplement.',
    arabic:
      'مرحبًا {{name}}، لا بد أن عرض السعر وصلك. إذا أردت إضافة أو تغيير أي شيء، أخبرني وسأعدّله. ولتثبيت التاريخ، يكفي أن تؤكد.',
  },
  quote_chase_3d: {
    hinglish:
      'Hi {{name}}, {{eventDate}} ki date abhi open hai, lekin dusri enquiries bhi aa rahi hain. Quotation mein kuch samajh na aaya ho toh main call par samjha deta hoon — kab free hain aap?',
    english:
      'Hi {{name}}, {{eventDate}} is still open, but other enquiries are coming in. If anything in the quotation is unclear, I can walk you through it on a call — when are you free?',
    french:
      "Bonjour {{name}}, la date du {{eventDate}} est encore libre, mais d'autres demandes arrivent. Si un point du devis n'est pas clair, je peux vous l'expliquer par téléphone — quand êtes-vous disponible ?",
    arabic:
      'مرحبًا {{name}}، تاريخ {{eventDate}} ما زال متاحًا، لكن هناك استفسارات أخرى. إذا كان أي شيء في عرض السعر غير واضح، أشرحه لك بمكالمة — متى تكون متاحًا؟',
  },
  quote_chase_7d: {
    hinglish:
      'Hi {{name}}, quotation ko lekar final check-in. Agar budget ya package mein kuch adjust karna hai toh khul ke bataiye — hum aapke hisaab se best possible option nikalenge. Agar plan change ho gaya hai, woh bhi bata dijiye taaki main date release kar doon.',
    english:
      'Hi {{name}}, a final check-in on the quotation. If anything needs adjusting, tell me openly and we will find the best possible option for you. If plans have changed, let me know so I can release the date.',
    french:
      'Bonjour {{name}}, dernier point sur le devis. Si quelque chose doit être ajusté, dites-le-moi franchement et nous trouverons la meilleure option possible. Si vos plans ont changé, dites-le-moi aussi pour que je libère la date.',
    arabic:
      'مرحبًا {{name}}، متابعة أخيرة بخصوص عرض السعر. إذا احتجت أي تعديل، أخبرني بصراحة وسنجد أفضل خيار ممكن لك. وإذا تغيرت خططك، أخبرني لأحرّر التاريخ.',
  },
  no_show_30m: {
    hinglish:
      'Hi {{name}}, lagta hai aap busy ho gaye — koi baat nahi. Jab free ho, bas ek time bata dijiye, main dobara call kar lunga.',
    english:
      'Hi {{name}}, looks like you got busy — no problem at all. Just tell me a time that works and I will call again.',
    french:
      'Bonjour {{name}}, vous semblez avoir été occupé — aucun souci. Dites-moi simplement un horaire qui vous convient et je vous rappellerai.',
    arabic:
      'مرحبًا {{name}}، يبدو أنك انشغلت — لا مشكلة أبدًا. فقط أخبرني بوقت يناسبك وسأتصل مجددًا.',
  },
  no_show_1d: {
    hinglish:
      'Hi {{name}}, kal ki call miss ho gayi thi. Kya aaj koi time suit karega? Event ki planning ke liye bas kuch minute chahiye.',
    english:
      'Hi {{name}}, we missed our call yesterday. Would any time today suit you? I only need a few minutes for your event planning.',
    french:
      "Bonjour {{name}}, nous avons manqué notre appel hier. Un horaire aujourd'hui vous conviendrait-il ? Il me faut juste quelques minutes pour votre événement.",
    arabic:
      'مرحبًا {{name}}، فاتتنا مكالمتنا أمس. هل يناسبك أي وقت اليوم؟ أحتاج بضع دقائق فقط لتخطيط مناسبتك.',
  },
  no_show_3d: {
    hinglish:
      'Hi {{name}}, agar call ka time nahi mil raha toh yahin chat par hi details share kar dijiye — date, city aur guests. Main yahin se aage badha dunga.',
    english:
      'Hi {{name}}, if a call is hard to fit in, just share the details here — date, city and guests — and I will take it forward from here.',
    french:
      "Bonjour {{name}}, si un appel est difficile à caser, partagez simplement les détails ici — date, ville et invités — et je m'en occupe.",
    arabic:
      'مرحبًا {{name}}، إذا صعب ترتيب مكالمة، شارك التفاصيل هنا — التاريخ والمدينة والضيوف — وسأتابع من هنا.',
  },
  nurture_30d: {
    hinglish:
      'Hi {{name}}, {{businessName}} se check-in kar raha tha. Event planning kaisi chal rahi hai? {{city}} mein kuch help chahiye ho toh hum yahin hain.',
    english:
      'Hi {{name}}, checking in from {{businessName}}. How is the event planning going? If you need any help in {{city}}, we are right here.',
    french:
      "Bonjour {{name}}, je prends de vos nouvelles de la part de {{businessName}}. Comment avance l'organisation ? Si vous avez besoin d'aide à {{city}}, nous sommes là.",
    arabic:
      'مرحبًا {{name}}، أطمئن عليك من {{businessName}}. كيف تسير تحضيرات المناسبة؟ إذا احتجت أي مساعدة في {{city}}، نحن هنا.',
  },
  nurture_60d: {
    hinglish:
      'Hi {{name}}, event ki date nazdeek aa rahi hogi. Agar venue, decor ya planning mein kuch pending hai toh bataiye — hum last-minute bhi sambhal lete hain.',
    english:
      'Hi {{name}}, your event date must be getting closer. If anything is still pending — venue, decor or planning — tell us; we handle last-minute requests too.',
    french:
      "Bonjour {{name}}, la date de votre événement approche. S'il reste quelque chose en attente — lieu, décoration ou organisation — dites-le-nous ; nous gérons aussi les demandes de dernière minute.",
    arabic:
      'مرحبًا {{name}}، لا بد أن تاريخ مناسبتك يقترب. إذا كان أي شيء ما زال معلقًا — المكان أو الديكور أو التخطيط — أخبرنا؛ نتعامل مع الطلبات الأخيرة أيضًا.',
  },
  nurture_90d: {
    hinglish:
      'Hi {{name}}, kaafi time ho gaya baat hue. Agar aage koi event plan ho — shaadi, birthday ya corporate — toh {{businessName}} ko yaad rakhiyega. Koi pressure nahi, bas ek hello!',
    english:
      'Hi {{name}}, it has been a while. If you plan any event ahead — wedding, birthday or corporate — keep {{businessName}} in mind. No pressure, just saying hello!',
    french:
      'Bonjour {{name}}, cela fait un moment. Si vous prévoyez un événement — mariage, anniversaire ou entreprise — pensez à {{businessName}}. Sans pression, juste un bonjour !',
    arabic:
      'مرحبًا {{name}}، مر وقت طويل. إذا خططت لأي مناسبة قادمة — زفاف أو عيد ميلاد أو فعالية شركة — تذكّر {{businessName}}. بدون أي ضغط، فقط أقول مرحبًا!',
  },
  review_ask: {
    hinglish:
      'Hi {{name}}, aapke event ka hissa banna humare liye khushi ki baat thi! Agar experience accha raha ho toh ek chhota sa review de dijiye — isse dusre families ko hum tak pahunchne mein madad milti hai.',
    english:
      'Hi {{name}}, it was a pleasure being part of your event! If you had a good experience, a short review would mean a lot — it helps other families find us.',
    french:
      "Bonjour {{name}}, ce fut un plaisir de faire partie de votre événement ! Si l'expérience vous a plu, un petit avis nous aiderait beaucoup — il permet à d'autres familles de nous trouver.",
    arabic:
      'مرحبًا {{name}}، كان من دواعي سرورنا أن نكون جزءًا من مناسبتك! إذا كانت تجربتك جيدة، فتقييم قصير يعني لنا الكثير — يساعد عائلات أخرى على الوصول إلينا.',
  },
  referral_ask: {
    hinglish:
      'Hi {{name}}, ummeed hai event ki yaadein abhi bhi taaza hain! Agar aapke kisi dost ya family member ka event aane wala ho, toh {{businessName}} ka naam zaroor suggest kijiyega — hum unka bhi utna hi khayal rakhenge.',
    english:
      'Hi {{name}}, hope the event memories are still fresh! If a friend or family member has an event coming up, please do mention {{businessName}} — we will take just as good care of them.',
    french:
      "Bonjour {{name}}, j'espère que les souvenirs de l'événement sont encore frais ! Si un proche prépare un événement, pensez à mentionner {{businessName}} — nous prendrons soin d'eux tout autant.",
    arabic:
      'مرحبًا {{name}}، آمل أن ذكريات المناسبة ما زالت حاضرة! إذا كان لدى صديق أو فرد من العائلة مناسبة قادمة، اذكر {{businessName}} — وسنهتم بهم بنفس القدر.',
  },
  satisfaction_check: {
    hinglish:
      'Hi {{name}}, event kaisa raha? Aapka experience jaanna chahte hain — sab kuch ummeed ke hisaab se raha ya kuch better ho sakta tha?',
    english:
      'Hi {{name}}, how did the event go? We would love to hear about your experience — did everything go as hoped, or could something have been better?',
    french:
      "Bonjour {{name}}, comment s'est passé l'événement ? Nous aimerions connaître votre expérience — tout s'est-il passé comme espéré, ou quelque chose aurait-il pu être mieux ?",
    arabic:
      'مرحبًا {{name}}، كيف كانت المناسبة؟ نود سماع تجربتك — هل سار كل شيء كما تمنيت، أم كان هناك ما يمكن تحسينه؟',
  },
  private_feedback_ask: {
    hinglish:
      'Hi {{name}}, aapki baat sunkar afsos hua. Kripya yahin detail mein bataiye kya gadbad hui — main personally isse dekhta hoon aur aapko update dunga.',
    english:
      'Hi {{name}}, I am sorry to hear that. Please tell me here in detail what went wrong — I will look into it personally and update you.',
    french:
      "Bonjour {{name}}, je suis désolé d'entendre cela. Dites-moi ici en détail ce qui s'est mal passé — je m'en occupe personnellement et je vous tiendrai au courant.",
    arabic:
      'مرحبًا {{name}}، آسف لسماع ذلك. أخبرني هنا بالتفصيل ما الذي حدث — سأتابع الأمر شخصيًا وأطلعك على المستجدات.',
  },
};

export interface TemplateVars {
  name?: string;
  businessName?: string;
  eventDate?: string;
  city?: string;
  [key: string]: string | undefined;
}

/** Render a template; missing placeholders are removed cleanly. */
export function renderTemplate(
  templateKey: TemplateKey,
  language: AutomationLanguage,
  vars: TemplateVars = {}
): string {
  const raw = MESSAGE_TEMPLATES[templateKey][language];
  return raw
    .replace(/\{\{(\w+)\}\}/g, (_m, key: string) => vars[key]?.trim() ?? '')
    .replace(/\s+([,.!?؟،])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+$/g, '')
    .trim();
}

/**
 * Opt-out detection across the four template languages. Whole-message
 * or leading-keyword match only, so "don't stop, keep going" or a
 * sentence merely containing the word does not unsubscribe anyone.
 */
const OPT_OUT_PATTERNS: readonly RegExp[] = [
  /^(stop|unsubscribe|opt[\s-]?out|remove me|no more messages?)\b/i,
  /^(band karo|band kar do|mat bhejo|message mat karo|ruk jao)\b/i,
  /^(arr[êe]t|stop|d[ée]sinscription|ne plus recevoir)\b/i,
  /^(توقف|إلغاء الاشتراك|لا ترسل)/,
];

export function isOptOutMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return OPT_OUT_PATTERNS.some((re) => re.test(trimmed));
}

export type FollowUpStopReason =
  'opted_out' | 'replied' | 'status_terminal' | 'completed';

export interface FollowUpInput {
  sequence: SequenceId;
  /** Anchor timestamp per SEQUENCES[sequence].anchor. */
  anchorAt: number | Date;
  now: number | Date;
  /** Step ids already sent for this lead + sequence. */
  sentStepIds?: readonly string[];
  /** Latest inbound message time, if any. */
  lastInboundAt?: number | Date | null;
  optedOut?: boolean;
  status?: LeadStatus;
}

export type FollowUpDecision =
  | {
      action: 'send';
      step: SequenceStep;
      dueAt: number;
      /** True when this step is being sent after its ideal time. */
      overdue: boolean;
    }
  | { action: 'wait'; step: SequenceStep; dueAt: number }
  | { action: 'stop'; reason: FollowUpStopReason };

/**
 * Decide the next follow-up. Guard order is deliberate:
 * opt-out > reply > terminal status > schedule. A reply at or after
 * the anchor stops the sequence (a human/AI conversation is live);
 * only the earliest unsent step is ever due, so a lead who was
 * unreachable for days gets one message, not a burst of three.
 */
export function nextFollowUp(input: FollowUpInput): FollowUpDecision {
  if (input.optedOut) return { action: 'stop', reason: 'opted_out' };

  const anchorAt = toMs(input.anchorAt);
  const now = toMs(input.now);

  if (input.lastInboundAt != null && toMs(input.lastInboundAt) >= anchorAt) {
    return { action: 'stop', reason: 'replied' };
  }

  const definition = SEQUENCES[input.sequence];
  if (input.status && definition.stoppedByStatuses.includes(input.status)) {
    return { action: 'stop', reason: 'status_terminal' };
  }

  const sent = new Set(input.sentStepIds ?? []);
  const next = definition.steps.find((step) => !sent.has(step.id));
  if (!next) return { action: 'stop', reason: 'completed' };

  const dueAt = anchorAt + next.offsetMs;
  if (now >= dueAt) {
    return { action: 'send', step: next, dueAt, overdue: now > dueAt };
  }
  return { action: 'wait', step: next, dueAt };
}

/* ------------------------------------------------------------------ */
/* Hot-lead alert                                                      */
/* ------------------------------------------------------------------ */

export interface HotSignals {
  /** Shared an event date. */
  dateShared?: boolean;
  /** Shared a budget range (value itself is never needed here). */
  budgetShared?: boolean;
  /** Shared city/venue. */
  cityShared?: boolean;
  /** Shared guest count. */
  guestsShared?: boolean;
  askedAvailability?: boolean;
  askedForQuotation?: boolean;
  requestedCall?: boolean;
  /** Viewed/opened the quotation or demo link. */
  viewedQuotation?: boolean;
  /** Days until the event, if known. Urgency signal. */
  eventInDays?: number | null;
  /** Minutes between our message and their reply, if known. */
  replyWithinMinutes?: number | null;
}

export interface HotAlertInput {
  signals: HotSignals;
  now: number | Date;
  optedOut?: boolean;
  /** When the owner was last alerted about this lead. */
  lastAlertedAt?: number | Date | null;
  /** Duplicate-alert suppression window. Default 6h. */
  cooldownMs?: number;
  /** Score at/above which the owner is alerted. Default 60. */
  threshold?: number;
}

export interface HotAlertDecision {
  alert: boolean;
  level: 'hot' | 'warm' | 'cold';
  score: number;
  reasons: string[];
  suppressedReason?: 'opted_out' | 'cooldown' | 'below_threshold';
}

const SIGNAL_WEIGHTS: ReadonlyArray<
  readonly [keyof HotSignals, number, string]
> = [
  ['requestedCall', 30, 'requested a call'],
  ['askedForQuotation', 25, 'asked for a quotation'],
  ['askedAvailability', 20, 'asked about availability'],
  ['viewedQuotation', 15, 'viewed the quotation'],
  ['dateShared', 15, 'shared event date'],
  ['budgetShared', 15, 'shared budget range'],
  ['cityShared', 10, 'shared city/venue'],
  ['guestsShared', 10, 'shared guest count'],
];

/**
 * Score buying intent and decide whether to ping the owner now.
 * Qualification completeness + explicit intent signals; urgency
 * (event soon, fast reply) adds a bonus. Cooldown prevents alert
 * spam for the same lead; opt-out always suppresses.
 */
export function decideHotAlert(input: HotAlertInput): HotAlertDecision {
  const reasons: string[] = [];
  let score = 0;

  for (const [key, weight, label] of SIGNAL_WEIGHTS) {
    if (input.signals[key]) {
      score += weight;
      reasons.push(label);
    }
  }
  const { eventInDays, replyWithinMinutes } = input.signals;
  if (eventInDays != null && eventInDays >= 0 && eventInDays <= 30) {
    score += 15;
    reasons.push('event within 30 days');
  } else if (eventInDays != null && eventInDays > 30 && eventInDays <= 90) {
    score += 5;
    reasons.push('event within 90 days');
  }
  if (replyWithinMinutes != null && replyWithinMinutes <= 10) {
    score += 10;
    reasons.push('replied within 10 minutes');
  }

  score = Math.min(score, 100);
  const threshold = input.threshold ?? 60;
  const level = score >= threshold ? 'hot' : score >= 30 ? 'warm' : 'cold';

  if (input.optedOut) {
    return {
      alert: false,
      level,
      score,
      reasons,
      suppressedReason: 'opted_out',
    };
  }
  if (score < threshold) {
    return {
      alert: false,
      level,
      score,
      reasons,
      suppressedReason: 'below_threshold',
    };
  }
  const cooldownMs = input.cooldownMs ?? 6 * HOUR_MS;
  if (
    input.lastAlertedAt != null &&
    toMs(input.now) - toMs(input.lastAlertedAt) < cooldownMs
  ) {
    return {
      alert: false,
      level,
      score,
      reasons,
      suppressedReason: 'cooldown',
    };
  }
  return { alert: true, level, score, reasons };
}

/* ------------------------------------------------------------------ */
/* Review / referral ask                                               */
/* ------------------------------------------------------------------ */

export type Satisfaction = 'happy' | 'neutral' | 'unhappy';

export interface ReviewReferralInput {
  eventCompletedAt: number | Date;
  now: number | Date;
  /** Known from a satisfaction check / conversation, if any. */
  satisfaction?: Satisfaction | null;
  reviewAskedAt?: number | Date | null;
  referralAskedAt?: number | Date | null;
  optedOut?: boolean;
}

export type ReviewReferralAction =
  | 'ask_satisfaction'
  | 'ask_review'
  | 'ask_referral'
  | 'private_feedback'
  | 'wait'
  | 'none';

export interface ReviewReferralDecision {
  action: ReviewReferralAction;
  /** When the action becomes due (for "wait"). */
  dueAt?: number;
  /**
   * Routing: happy → public review + referral; neutral/unhappy →
   * private feedback only (never push a public review); unknown →
   * ask satisfaction first. `alertOwner` for unhappy clients.
   */
  route: 'public' | 'private' | 'none';
  alertOwner: boolean;
  templateKey?: TemplateKey;
  reason: string;
}

const REVIEW_DELAY_MS = 1 * DAY_MS; // day after the event, memories fresh
const REFERRAL_DELAY_MS = 7 * DAY_MS; // a week later, separate ask
const SATISFACTION_DELAY_MS = 1 * DAY_MS;

/**
 * Timing + routing for post-event asks. One ask at a time: review
 * first (happy clients), referral a week after the event, and only
 * once each. Unhappy clients are routed to private feedback with an
 * owner alert — never to a public review link.
 */
export function decideReviewReferralAsk(
  input: ReviewReferralInput
): ReviewReferralDecision {
  const done = (reason: string): ReviewReferralDecision => ({
    action: 'none',
    route: 'none',
    alertOwner: false,
    reason,
  });
  if (input.optedOut) return done('opted_out');

  const completedAt = toMs(input.eventCompletedAt);
  const now = toMs(input.now);
  if (now < completedAt) return done('event_not_completed');

  if (input.satisfaction === 'unhappy') {
    return {
      action: 'private_feedback',
      route: 'private',
      alertOwner: true,
      templateKey: 'private_feedback_ask',
      reason: 'unhappy_client_private_recovery',
    };
  }
  if (input.satisfaction === 'neutral') {
    return {
      action: 'private_feedback',
      route: 'private',
      alertOwner: false,
      templateKey: 'private_feedback_ask',
      reason: 'neutral_client_private_feedback_first',
    };
  }
  if (input.satisfaction == null) {
    const dueAt = completedAt + SATISFACTION_DELAY_MS;
    if (now < dueAt) {
      return {
        action: 'wait',
        dueAt,
        route: 'private',
        alertOwner: false,
        reason: 'satisfaction_check_not_due',
      };
    }
    return {
      action: 'ask_satisfaction',
      route: 'private',
      alertOwner: false,
      templateKey: 'satisfaction_check',
      reason: 'satisfaction_unknown',
    };
  }

  // Happy client: review first, referral later, each exactly once.
  if (input.reviewAskedAt == null) {
    const dueAt = completedAt + REVIEW_DELAY_MS;
    if (now < dueAt) {
      return {
        action: 'wait',
        dueAt,
        route: 'public',
        alertOwner: false,
        reason: 'review_ask_not_due',
      };
    }
    return {
      action: 'ask_review',
      route: 'public',
      alertOwner: false,
      templateKey: 'review_ask',
      reason: 'happy_client_review_due',
    };
  }
  if (input.referralAskedAt == null) {
    const dueAt = Math.max(
      completedAt + REFERRAL_DELAY_MS,
      toMs(input.reviewAskedAt) + 3 * DAY_MS
    );
    if (now < dueAt) {
      return {
        action: 'wait',
        dueAt,
        route: 'public',
        alertOwner: false,
        reason: 'referral_ask_not_due',
      };
    }
    return {
      action: 'ask_referral',
      route: 'public',
      alertOwner: false,
      templateKey: 'referral_ask',
      reason: 'happy_client_referral_due',
    };
  }
  return done('review_and_referral_already_asked');
}

/* ------------------------------------------------------------------ */
/* Reactivation segmentation                                           */
/* ------------------------------------------------------------------ */

export type BudgetBand = 'unknown' | 'low' | 'mid' | 'high' | 'premium';

/**
 * Currency-agnostic band thresholds in the account's own currency
 * units. Callers pass thresholds matching their market; defaults are
 * only a starting point and are never shown to clients.
 */
export interface BudgetThresholds {
  mid: number;
  high: number;
  premium: number;
}

export const DEFAULT_BUDGET_THRESHOLDS: BudgetThresholds = {
  mid: 50_000,
  high: 150_000,
  premium: 300_000,
};

export function budgetBandFor(
  budget: number | null | undefined,
  thresholds: BudgetThresholds = DEFAULT_BUDGET_THRESHOLDS
): BudgetBand {
  if (budget == null || !Number.isFinite(budget) || budget <= 0) {
    return 'unknown';
  }
  if (budget >= thresholds.premium) return 'premium';
  if (budget >= thresholds.high) return 'high';
  if (budget >= thresholds.mid) return 'mid';
  return 'low';
}

/** "2027-02" style key (UTC) or "unknown". */
export function eventMonthKey(
  eventDate: number | Date | null | undefined
): string {
  if (eventDate == null) return 'unknown';
  const d = new Date(toMs(eventDate));
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface ReactivationContact {
  id: string;
  /** Explicit marketing opt-in. Anything else is excluded. */
  optedIn: boolean;
  optedOut?: boolean;
  eventDate?: number | Date | null;
  budget?: number | null;
  status: LeadStatus;
  /** Previous reactivation/outreach send times (frequency cap). */
  outreachAt?: readonly (number | Date)[];
}

export interface ReactivationOptions {
  now: number | Date;
  /** Only this event month ("YYYY-MM"), if set. */
  eventMonth?: string;
  budgetBands?: readonly BudgetBand[];
  statuses?: readonly LeadStatus[];
  thresholds?: BudgetThresholds;
  /** Max outreach touches in the rolling window. Default 2. */
  maxTouchesInWindow?: number;
  /** Rolling window for the cap. Default 30 days. */
  windowMs?: number;
  /** Minimum gap since the last touch. Default 14 days. */
  minGapMs?: number;
}

export interface ReactivationResult {
  eligible: Array<{
    id: string;
    segmentKey: string;
    eventMonth: string;
    budgetBand: BudgetBand;
    status: LeadStatus;
  }>;
  /** segmentKey → contact ids, in eligible order. */
  segments: Record<string, string[]>;
  excluded: Array<{ id: string; reason: string }>;
}

/**
 * Segment dormant contacts for a reactivation campaign.
 * Hard rules: opt-in only (optedIn === true and not opted out),
 * booked/won never reactivated, frequency cap + minimum gap always
 * applied. Output is deterministic: soonest event first, then id.
 */
export function segmentReactivation(
  contacts: readonly ReactivationContact[],
  options: ReactivationOptions
): ReactivationResult {
  const now = toMs(options.now);
  const windowMs = options.windowMs ?? 30 * DAY_MS;
  const maxTouches = options.maxTouchesInWindow ?? 2;
  const minGapMs = options.minGapMs ?? 14 * DAY_MS;

  const eligible: ReactivationResult['eligible'] = [];
  const excluded: ReactivationResult['excluded'] = [];
  const sortable: Array<{ sortAt: number; entry: (typeof eligible)[number] }> =
    [];

  for (const contact of contacts) {
    const exclude = (reason: string) =>
      excluded.push({ id: contact.id, reason });

    if (contact.optedOut) {
      exclude('opted_out');
      continue;
    }
    if (contact.optedIn !== true) {
      exclude('not_opted_in');
      continue;
    }
    if (contact.status === 'booked' || contact.status === 'won') {
      exclude('already_booked');
      continue;
    }
    if (options.statuses && !options.statuses.includes(contact.status)) {
      exclude('status_filtered');
      continue;
    }

    const eventMonth = eventMonthKey(contact.eventDate);
    if (options.eventMonth && eventMonth !== options.eventMonth) {
      exclude('event_month_filtered');
      continue;
    }
    const budgetBand = budgetBandFor(contact.budget, options.thresholds);
    if (options.budgetBands && !options.budgetBands.includes(budgetBand)) {
      exclude('budget_band_filtered');
      continue;
    }

    const touches = (contact.outreachAt ?? []).map(toMs);
    const inWindow = touches.filter((t) => now - t < windowMs && t <= now);
    if (inWindow.length >= maxTouches) {
      exclude('frequency_cap');
      continue;
    }
    const lastTouch = touches.length ? Math.max(...touches) : null;
    if (lastTouch != null && now - lastTouch < minGapMs) {
      exclude('min_gap');
      continue;
    }

    const entry = {
      id: contact.id,
      segmentKey: `${eventMonth}|${budgetBand}|${contact.status}`,
      eventMonth,
      budgetBand,
      status: contact.status,
    };
    sortable.push({
      sortAt: contact.eventDate != null ? toMs(contact.eventDate) : Infinity,
      entry,
    });
  }

  sortable.sort(
    (a, b) => a.sortAt - b.sortAt || a.entry.id.localeCompare(b.entry.id)
  );
  const segments: Record<string, string[]> = {};
  for (const { entry } of sortable) {
    eligible.push(entry);
    (segments[entry.segmentKey] ??= []).push(entry.id);
  }
  return { eligible, segments, excluded };
}

/* ------------------------------------------------------------------ */
/* ROI funnel                                                          */
/* ------------------------------------------------------------------ */

export type FunnelStage = 'lead' | 'qualified' | 'quote' | 'booked';

const STAGE_RANK: Record<FunnelStage, number> = {
  lead: 0,
  qualified: 1,
  quote: 2,
  booked: 3,
};

export interface FunnelLead {
  /** Acquisition source, e.g. "meta_ads", "instagram_dm", "referral". */
  source: string;
  createdAt: number | Date;
  firstResponseAt?: number | Date | null;
  qualifiedAt?: number | Date | null;
  quoteSentAt?: number | Date | null;
  bookedAt?: number | Date | null;
  /** Furthest stage reached, if timestamps are not tracked. */
  stage?: FunnelStage;
}

export interface FunnelStats {
  source: string;
  leads: number;
  qualified: number;
  quotes: number;
  booked: number;
  /** Stage-to-stage conversion, 0–1, null when denominator is 0. */
  leadToQualified: number | null;
  qualifiedToQuote: number | null;
  quoteToBooked: number | null;
  leadToBooked: number | null;
  /** Ad spend for this source in account currency, if provided. */
  spend: number | null;
  /** Cost per lead / qualified lead / booking. Null if unknowable. */
  cpl: number | null;
  cpql: number | null;
  cpb: number | null;
  responseTime: {
    responded: number;
    /** Minutes to first response. Null when nobody responded. */
    medianMinutes: number | null;
    meanMinutes: number | null;
    /** Share of all leads answered within the window, 0–1. */
    within5Min: number | null;
    within60Min: number | null;
  };
}

function furthestStage(lead: FunnelLead): FunnelStage {
  let stage: FunnelStage = lead.stage ?? 'lead';
  const bump = (candidate: FunnelStage, at: unknown) => {
    if (at != null && STAGE_RANK[candidate] > STAGE_RANK[stage]) {
      stage = candidate;
    }
  };
  bump('qualified', lead.qualifiedAt);
  bump('quote', lead.quoteSentAt);
  bump('booked', lead.bookedAt);
  return stage;
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

function computeStats(
  source: string,
  leads: readonly FunnelLead[],
  spend: number | null
): FunnelStats {
  let qualified = 0;
  let quotes = 0;
  let booked = 0;
  const responseMinutes: number[] = [];

  for (const lead of leads) {
    const rank = STAGE_RANK[furthestStage(lead)];
    if (rank >= STAGE_RANK.qualified) qualified += 1;
    if (rank >= STAGE_RANK.quote) quotes += 1;
    if (rank >= STAGE_RANK.booked) booked += 1;
    if (lead.firstResponseAt != null) {
      const minutes =
        (toMs(lead.firstResponseAt) - toMs(lead.createdAt)) / 60000;
      if (Number.isFinite(minutes) && minutes >= 0) {
        responseMinutes.push(minutes);
      }
    }
  }

  responseMinutes.sort((a, b) => a - b);
  const responded = responseMinutes.length;
  const median =
    responded === 0
      ? null
      : responded % 2 === 1
        ? responseMinutes[(responded - 1) / 2]
        : (responseMinutes[responded / 2 - 1] +
            responseMinutes[responded / 2]) /
          2;
  const mean =
    responded === 0
      ? null
      : responseMinutes.reduce((sum, m) => sum + m, 0) / responded;

  const cost = (count: number) =>
    spend != null && count > 0 ? spend / count : null;

  return {
    source,
    leads: leads.length,
    qualified,
    quotes,
    booked,
    leadToQualified: ratio(qualified, leads.length),
    qualifiedToQuote: ratio(quotes, qualified),
    quoteToBooked: ratio(booked, quotes),
    leadToBooked: ratio(booked, leads.length),
    spend,
    cpl: cost(leads.length),
    cpql: cost(qualified),
    cpb: cost(booked),
    responseTime: {
      responded,
      medianMinutes: median,
      meanMinutes: mean,
      within5Min: ratio(
        responseMinutes.filter((m) => m <= 5).length,
        leads.length
      ),
      within60Min: ratio(
        responseMinutes.filter((m) => m <= 60).length,
        leads.length
      ),
    },
  };
}

export interface RoiFunnel {
  total: FunnelStats;
  /** Per-source stats, most leads first, then source name. */
  bySource: FunnelStats[];
}

/**
 * source → lead → qualified → quote → booked, with CPL / CPQL / CPB
 * and first-response-time stats. Spend is per source; sources with
 * spend but no leads still appear (that money bought nothing — the
 * owner should see it). Unknown spend yields null costs, never 0.
 */
export function computeRoiFunnel(
  leads: readonly FunnelLead[],
  spendBySource: Readonly<Record<string, number>> = {}
): RoiFunnel {
  const grouped = new Map<string, FunnelLead[]>();
  for (const lead of leads) {
    const source = lead.source?.trim() || 'unknown';
    (grouped.get(source) ?? grouped.set(source, []).get(source)!).push(lead);
  }
  for (const source of Object.keys(spendBySource)) {
    if (!grouped.has(source)) grouped.set(source, []);
  }

  const bySource = [...grouped.entries()]
    .map(([source, sourceLeads]) =>
      computeStats(
        source,
        sourceLeads,
        source in spendBySource ? spendBySource[source] : null
      )
    )
    .sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source));

  const spendValues = Object.values(spendBySource);
  const totalSpend = spendValues.length
    ? spendValues.reduce((sum, v) => sum + v, 0)
    : null;

  return { total: computeStats('total', leads, totalSpend), bySource };
}
