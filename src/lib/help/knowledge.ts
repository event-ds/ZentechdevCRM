/**
 * In-CRM help knowledge base + local retrieval engine.
 *
 * This is the always-available fallback brain for the floating
 * Muse/Jerry help chatbot. The API route may first ask the Muse
 * brain (env MUSE_BRAIN_URL — see src/app/api/help/chat/route.ts);
 * when that is unset, unreachable, or unsure, answers come from
 * here. No OpenAI / Anthropic model is ever used for help.
 *
 * Flow contract (product rule): the AI answers FIRST. Only when
 * the answer is low-confidence, or the user taps "Not solved",
 * does the UI create a support ticket for the ZenTechDev support
 * team in Muse (POST /api/help/tickets). WhatsApp is only a
 * fallback link on that escalation card, never the first route.
 *
 * Plan awareness: every entry carries `minPlan` (mirroring
 * src/lib/plan-gate.ts, rebalanced: Plan 1 = basic capture only
 * (website + WhatsApp/IG instant reply, inbox, basic contacts);
 * Plan 2 = + qualification, calendar booking, follow-up LITE,
 * pipelines, broadcasts; Plan 3 = full money/ops Studio OS).
 * Answers for a locked feature explain what it does, say which
 * plan unlocks it, and route upgrades through ZenTechDev.
 * No pricing figures anywhere — tiers are named, never priced.
 */

import { normalizePlanTier, type PlanTier } from '@/lib/plan-gate';
import { diagnoseError } from './health';

export type HelpLang = 'en' | 'hinglish';

export interface HelpEntry {
  id: string;
  title: string;
  /** Lowercase match phrases/words (English + Hinglish spellings). */
  keywords: string[];
  /** Minimum plan tier that unlocks the feature (default 1). */
  minPlan?: PlanTier;
  answer: Record<HelpLang, string>;
}

export interface HelpAnswer {
  answer: string;
  lang: HelpLang;
  plan: PlanTier;
  /** 0..1 retrieval confidence. Below ESCALATE_BELOW = unsure. */
  confidence: number;
  matchedId: string | null;
  /** True when unsure — UI offers the support-ticket escalation. */
  escalate: boolean;
  /** WhatsApp fallback link, question prefilled. Fallback only. */
  escalationUrl: string;
  source: 'local' | 'muse-brain';
}

export const ESCALATE_BELOW = 0.35;

/** ZenTechDev WhatsApp (fallback only — tickets are the main route). */
export const SUPPORT_WHATSAPP = '917424354909';

export function escalationUrl(question: string, lang: HelpLang): string {
  const intro =
    lang === 'hinglish'
      ? 'Hi ZenTechDev, CRM help chahiye. Mera sawaal: '
      : 'Hi ZenTechDev, I need help with the CRM. My question: ';
  return `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(
    intro + question.trim()
  )}`;
}

const e = (
  id: string,
  title: string,
  keywords: string[],
  en: string,
  hinglish: string,
  minPlan: PlanTier = 1
): HelpEntry => ({ id, title, keywords, minPlan, answer: { en, hinglish } });

export const HELP_KNOWLEDGE: HelpEntry[] = [
  e(
    'dashboard',
    'Dashboard',
    [
      'dashboard',
      'home screen',
      'overview',
      'kpi',
      'stats',
      'summary',
      'aaj ka',
      'report dikh',
    ],
    "The Dashboard is your home screen: today's new leads, unread WhatsApp chats, message volume, pipeline value, reply queue and recent activity — all in one glance. Tap any card to jump straight to that section (Inbox, Pipelines, Contacts). If a number looks stale, pull to refresh or reopen the tab; it reads live CRM data.",
    'Dashboard aapki home screen hai: aaj ke new leads, unread WhatsApp chats, message volume, pipeline value, reply queue aur recent activity — sab ek nazar mein. Kisi bhi card par tap karo, seedha us section (Inbox, Pipelines, Contacts) mein pahunch jaoge. Number purana lage to refresh karo ya tab dobara kholo; ye live CRM data dikhata hai.'
  ),
  e(
    'whatsapp-inbox',
    'WhatsApp Inbox',
    [
      'whatsapp inbox',
      'inbox',
      'chat reply',
      'message reply',
      'customer chat',
      'reply kaise',
      'chat khol',
      'unread',
    ],
    'WhatsApp Inbox (bottom bar / sidebar) shows every customer conversation in one list, newest first, with unread badges. Open a chat to reply with text, media or a quick reply. The AI assistant can auto-reply to common questions; you can take over any chat manually at any time — your manual reply always wins. Use search at the top to find a customer by name or number.',
    'WhatsApp Inbox (bottom bar / sidebar) mein saari customer chats ek list mein dikhti hain, nayi wali upar, unread badge ke saath. Chat kholo aur text, media ya quick reply se jawab do. AI assistant common sawaalon ka auto-reply kar sakta hai; aap kabhi bhi manually takeover kar sakte ho — aapka manual reply hamesha final hota hai. Upar search se customer ko naam ya number se dhoondo.'
  ),
  e(
    'whatsapp-number-setup',
    'WhatsApp number setup',
    [
      'whatsapp number setup',
      'number connect',
      'number jod',
      'whatsapp connect',
      'api setup',
      'number change',
      'otp',
      'verify number',
      'cloud api',
    ],
    'Your WhatsApp business number is connected to the CRM by the ZenTechDev team — it is not a self-serve setting, because the number, templates and webhooks must be verified together. If you want to connect a number, change the number, or messages are not sending/receiving, raise it here and the support team will set it up with you. Keep the SIM/phone with that number handy — a verification code is needed during setup. Never share that code with anyone except during the live setup call with ZenTechDev.',
    'Aapka WhatsApp business number CRM se ZenTechDev team connect karti hai — ye self-serve setting nahi hai, kyunki number, templates aur webhooks saath mein verify hote hain. Number connect/change karna hai, ya messages jaa/aa nahi rahe, to yahin batao, support team aapke saath setup kar degi. Us number wala phone/SIM paas rakho — setup ke time verification code lagega. Wo code live setup call ke alawa kisi ke saath share mat karo.'
  ),
  e(
    'templates',
    'Message templates',
    [
      'template',
      'templates',
      'approved message',
      '24 hour',
      '24 ghante',
      'window band',
      'outside window',
      'first message',
    ],
    "WhatsApp rule: you can freely chat within 24 hours of the customer's last message. Outside that window, only a pre-approved template message can restart the conversation. Templates are created and approved through ZenTechDev (Meta reviews each one), then they appear in your composer/broadcast picker. If a template is rejected or you need a new one (offer, reminder, follow-up), tell the support team the exact wording you want.",
    'WhatsApp ka rule: customer ke last message ke 24 ghante ke andar free chat kar sakte ho. Uske baad sirf pre-approved template message se baat dobara shuru hoti hai. Templates ZenTechDev ke through bante aur approve hote hain (Meta har ek ko review karta hai), phir wo aapke composer/broadcast picker mein dikhte hain. Template reject ho ya naya chahiye (offer, reminder, follow-up), to exact wording support team ko bata do.'
  ),
  e(
    'opt-out',
    'Opt-out / STOP',
    [
      'opt out',
      'opt-out',
      'stop message',
      'unsubscribe',
      'block list',
      'band karo message',
      'spam complaint',
    ],
    'If a customer replies STOP (or asks to stop), the CRM marks them opted out and they are excluded from broadcasts and automations automatically. Never message an opted-out customer again unless they message you first and clearly opt back in. Respecting opt-outs protects your WhatsApp number from being restricted by Meta.',
    'Agar customer STOP reply kare (ya band karne ko bole), CRM unhe opted-out mark kar deta hai aur wo broadcasts/automations se automatically bahar ho jaate hain. Opted-out customer ko dobara message mat karo, jab tak wo khud pehle message karke clearly haan na bole. Opt-out respect karne se aapka WhatsApp number Meta restriction se bacha rehta hai.'
  ),
  e(
    'instagram-comment-dm',
    'Instagram comment-to-DM',
    [
      'instagram',
      'comment to dm',
      'comment dm',
      'reel comment',
      'post comment',
      'insta dm',
      'comment par dm',
      'auto dm',
    ],
    'Instagram comment-to-DM: when someone comments on your post/reel, the CRM can send them a private DM automatically (with your link/button) plus an optional public reply. Open the Instagram tab → Rules to see your active rule, the public reply text and the DM text, and the Trigger Log to see who triggered it. Connecting/reconnecting the Instagram account itself is done by ZenTechDev — if the tab shows disconnected, raise it here.',
    'Instagram comment-to-DM: jab koi aapki post/reel par comment karta hai, CRM use automatically private DM bhej sakta hai (aapke link/button ke saath) aur chaaho to public reply bhi. Instagram tab → Rules mein apni active rule, public reply aur DM text dekho, aur Trigger Log mein dekho kisne trigger kiya. Instagram account connect/reconnect ZenTechDev karta hai — tab mein disconnected dikhe to yahin batao.'
  ),
  e(
    'instagram-trigger-type',
    'Any comment vs specific keywords',
    [
      'anything',
      'any comment',
      'specific keyword',
      'keyword trigger',
      'demo keyword',
      'har comment',
      'sirf keyword',
      'trigger type',
    ],
    "You choose how comment-to-DM triggers: 'Any comment' fires on every comment on your posts/reels — best for maximum leads. 'Specific keywords' fires only when the comment contains your chosen word (for example DEMO or PRICE) — best when you ask viewers to comment a word in the reel. You can switch the trigger type and edit the keyword list in Instagram → Rules; the change applies to new comments from then on.",
    "Comment-to-DM trigger aap choose karte ho: 'Any comment' har comment par chalta hai — zyada leads ke liye best. 'Specific keywords' sirf tab chalta hai jab comment mein aapka chuna word ho (jaise DEMO ya PRICE) — jab reel mein viewers ko ek word comment karne ko bolo, tab best. Trigger type aur keyword list Instagram → Rules mein badal sakte ho; change uske baad ke naye comments par lagega."
  ),
  e(
    'contacts',
    'Contacts',
    [
      'contact',
      'contacts',
      'customer list',
      'lead add',
      'import',
      'csv',
      'number add',
      'tag lagao',
      'tags',
    ],
    "Contacts is your customer/lead book: name, number, tags and history for everyone who has messaged you. New WhatsApp/Instagram leads are added automatically. You can also add a contact manually, import a list, search, and tag contacts (for example 'wedding', 'hot lead') — tags are what you later use to pick a broadcast audience or filter the pipeline. Basic contacts are included on every plan, starting with Plan 1.",
    "Contacts aapki customer/lead book hai: naam, number, tags aur history, har us insaan ki jisne message kiya. Naye WhatsApp/Instagram leads automatically add ho jaate hain. Aap manually contact add, list import, search, aur tags bhi laga sakte ho (jaise 'wedding', 'hot lead') — tags se hi baad mein broadcast audience choose hoti hai aur pipeline filter hota hai. Basic contacts har plan mein milte hain, Plan 1 se shuru."
  ),
  e(
    'pipelines',
    'Pipelines',
    [
      'pipeline',
      'pipelines',
      'deal',
      'stage',
      'kanban',
      'lead stage',
      'booking stage',
      'deal move',
    ],
    'Pipelines shows your leads as cards moving through stages (for example New → Contacted → Quoted → Booked → Lost). Drag a card (or open it and change the stage) as the conversation progresses, and set the deal value/date so the Dashboard totals stay true. A lead sitting too long in one stage is your follow-up list — work it daily. Pipelines are included from Plan 2.',
    'Pipelines mein leads cards ki tarah stages mein aage badhte dikhte hain (jaise New → Contacted → Quoted → Booked → Lost). Baat aage badhe to card drag karo (ya khol ke stage badlo), aur deal value/date set rakho taaki Dashboard totals sahi rahein. Jo lead ek stage mein zyada din ruka hai, wahi aapki follow-up list hai — roz use clear karo. Pipelines Plan 2 aur upar mein milta hai.',
    2
  ),
  e(
    'broadcasts',
    'Broadcasts',
    [
      'broadcast',
      'bulk message',
      'sabko message',
      'campaign message',
      'offer bhejo',
      'announcement',
    ],
    'Broadcasts send one approved template message to a chosen audience (by tag or contact list). Pick the template, pick the audience, review the count, then send now or schedule. Opted-out contacts are excluded automatically. Send only to people who expect to hear from you — spam complaints can restrict your WhatsApp number. Delivery/read stats appear on the broadcast after sending. Broadcasts are included from Plan 2.',
    'Broadcasts se ek approved template message chosen audience ko jaata hai (tag ya contact list se). Template choose karo, audience choose karo, count check karo, phir abhi bhejo ya schedule karo. Opted-out contacts automatically bahar rehte hain. Sirf unhi ko bhejo jo aapse sunna expect karte hain — spam complaints se WhatsApp number restrict ho sakta hai. Bhejne ke baad delivery/read stats broadcast par dikhte hain. Broadcasts Plan 2 aur upar mein milte hain.',
    2
  ),
  e(
    'notifications',
    'Notifications',
    [
      'notification',
      'notifications',
      'alert',
      'bell',
      'new lead alert',
      'pata kaise chalega',
    ],
    'Notifications collects CRM alerts in one place: new leads, new messages needing a reply, booking/date events and system updates. The bell/bottom-bar badge shows the unread count. Tap a notification to jump to the exact chat or lead. If alerts feel too many or too few, tell support which events you want — do not just ignore the badge, a hot lead may be waiting.',
    'Notifications mein CRM ke saare alerts ek jagah milte hain: naye leads, reply maangte naye messages, booking/date events aur system updates. Bell/bottom-bar badge unread count dikhata hai. Notification tap karo, seedha usi chat ya lead par pahunch jaoge. Alerts zyada ya kam lagein to support ko batao kaunse events chahiye — badge ignore mat karo, hot lead wait kar raha ho sakta hai.'
  ),
  e(
    'meta-ads',
    'Meta Ads',
    [
      'meta ads',
      'facebook ads',
      'instagram ads',
      'ad leads',
      'ads dashboard',
      'campaign result',
      'ad spend',
      'roas',
    ],
    'Meta Ads shows your Facebook/Instagram ad campaigns and the leads they bring, inside the CRM — so an ad lead lands in the same inbox/pipeline as your WhatsApp leads. Ad account connection is set up by ZenTechDev; if the Ads tab is empty or disconnected, raise it here instead of changing settings yourself. Tip: reply to ad leads within minutes — speed is what turns ad clicks into bookings.',
    'Meta Ads mein aapke Facebook/Instagram ad campaigns aur unse aaye leads CRM ke andar dikhte hain — ad lead bhi wahi inbox/pipeline mein aata hai jahan WhatsApp leads aate hain. Ad account connection ZenTechDev set up karta hai; Ads tab khaali ya disconnected dikhe to khud settings badalne ke bajaye yahin batao. Tip: ad leads ko minutes mein reply karo — speed hi ad clicks ko bookings mein badalti hai.',
    3
  ),
  e(
    'zendev-locked',
    'ZenDev (locked)',
    [
      'zendev',
      'locked',
      'password',
      'api key',
      'automation setup',
      'flow setup',
      'ai agent setup',
      'settings api',
      'unlock',
    ],
    'ZenDev is the locked ZenTechDev developer area (automations, flows, AI agent and API setup). It is intentionally password-locked on every client account — you never need to open it. Anything inside it (WhatsApp/Instagram/Meta API connection, automation or AI-agent changes) is set up and managed for you by ZenTechDev. Just tell us here what you want changed and the support team will do it.',
    'ZenDev locked ZenTechDev developer area hai (automations, flows, AI agent aur API setup). Ye har client account par jaan-bujh kar password-locked hai — aapko ise kholne ki kabhi zaroorat nahi. Iske andar ki har cheez (WhatsApp/Instagram/Meta API connection, automation ya AI-agent changes) ZenTechDev aapke liye set up aur manage karta hai. Bas yahin bata do kya change chahiye, support team kar degi.'
  ),
  e(
    'booking',
    'Booking, qualification & calendar',
    [
      'booking',
      'calendar',
      'appointment',
      'meeting book',
      'call book',
      'slot',
      'date book',
      'schedule call',
      'qualification',
      'qualify',
      'budget pooch',
      'lead qualify',
    ],
    "Booking & qualification (Plan 2 and above): the AI assistant qualifies the lead and collects the customer's details on WhatsApp/Instagram — date, budget, location, name — and books a call/meeting into the calendar, then confirms to the customer automatically. You just show up to the booked calls and see them in the CRM. If booking questions or timings need changing, tell support the new script/hours.",
    'Booking & qualification (Plan 2 aur upar): AI assistant lead ko qualify karke WhatsApp/Instagram par customer ki details leta hai — date, budget, location, naam — aur calendar mein call/meeting book karke customer ko automatically confirm kar deta hai. Aapko bas booked calls par aana hai, wo CRM mein dikhti hain. Booking sawaal ya timings badalne hon to naya script/hours support ko bata do.',
    2
  ),
  e(
    'studio-overview',
    'Studio OS (Plan 3)',
    ['studio', 'studio os', 'plan 3 features', 'full studio'],
    'Studio OS is the Plan 3 suite inside the CRM: quotations, payments tracking, date holds, full follow-up autopilot, lead scoring, missed-call recovery, reviews & referrals, event operations, ROI reports, reactivation, multi-language and a client portal. Open the Studio tab to use it. If the Studio tab shows a lock, your account is not on Plan 3 yet — ask ZenTechDev about upgrading.',
    'Studio OS Plan 3 ki suite hai CRM ke andar: quotations, payments tracking, date holds, full follow-up autopilot, lead scoring, missed-call recovery, reviews & referrals, event operations, ROI reports, reactivation, multi-language aur client portal. Use karne ke liye Studio tab kholo. Studio tab par lock dikhe to aapka account abhi Plan 3 par nahi hai — upgrade ke liye ZenTechDev se baat karo.',
    3
  ),
  e(
    'quotation',
    'Quotations',
    [
      'quotation',
      'quote bhejo',
      'estimate',
      'proposal',
      'package price bhejna',
    ],
    'Quotations (Studio OS, Plan 3): build a quotation per customer — you customise the budget and what is included for that client — then send it as a clean link/PDF on WhatsApp. The customer views it, and acceptance is tracked in the CRM so you know who opened it and who said yes.',
    'Quotations (Studio OS, Plan 3): har customer ke liye quotation banao — budget aur kya-kya included hai, wo us client ke hisaab se customise karo — phir saaf link/PDF WhatsApp par bhejo. Customer use dekhta hai, aur acceptance CRM mein track hoti hai, taaki pata chale kisne khola aur kisne haan bola.',
    3
  ),
  e(
    'payments',
    'Payments tracking',
    [
      'payment',
      'payments',
      'advance',
      'due amount',
      'balance',
      'payment reminder',
      'paisa track',
    ],
    "Payments (Studio OS, Plan 3) tracks advance, balance and due dates per booking, and can remind the customer on WhatsApp before a due date — so money follow-ups stop depending on your memory. Record each payment as it arrives and the booking's balance updates everywhere.",
    'Payments (Studio OS, Plan 3) har booking ka advance, balance aur due dates track karta hai, aur due date se pehle customer ko WhatsApp par remind bhi kar sakta hai — taaki paiso ke follow-ups aapki yaad par na rukein. Jaise payment aaye, record kar do, booking ka balance har jagah update ho jaata hai.',
    3
  ),
  e(
    'date-hold',
    'Date holds',
    ['date hold', 'date block', 'date lock', 'calendar hold', 'date rok'],
    'Date holds (Studio OS, Plan 3) let you soft-block a date for a serious enquiry while they decide, with an expiry — so two customers are never promised the same date, and an expired hold frees the date automatically. Convert the hold to a booking when the advance arrives.',
    'Date holds (Studio OS, Plan 3) se aap serious enquiry ke liye date soft-block kar sakte ho jab tak wo decide kare, expiry ke saath — taaki ek date do customers ko promise na ho, aur expired hold date ko automatically free kar de. Advance aate hi hold ko booking mein badal do.',
    3
  ),
  e(
    'followup-lite',
    'Follow-up LITE',
    [
      'follow up lite',
      'welcome message',
      'reminder basic',
      'no-show',
      'no show',
      'appointment reminder',
      'booking reminder',
    ],
    'Follow-up LITE (Plan 2 and above) covers the basics automatically: a welcome message for new leads, a reminder before a booked call/meeting, and a polite no-show message if they miss it. Full multi-step follow-up sequences for quiet leads are Follow-up Autopilot on Plan 3.',
    'Follow-up LITE (Plan 2 aur upar) basics automatically sambhalta hai: naye leads ke liye welcome message, booked call/meeting se pehle reminder, aur miss ho jaaye to polite no-show message. Chup leads ke liye full multi-step follow-up sequences Plan 3 ke Follow-up Autopilot mein milti hain.',
    2
  ),
  e(
    'followup-autopilot',
    'Follow-up autopilot (full sequences)',
    [
      'follow up',
      'followup',
      'follow-up',
      'autopilot',
      'reminder automatic',
      'ghost',
      'reply nahi aaya',
      'sequence',
    ],
    'Follow-up autopilot (Studio OS, Plan 3) runs full follow-up sequences automatically for leads who went quiet — after a quotation, after a chat, before a held date expires — and stops the moment they reply or opt out. (Plan 2 includes Follow-up LITE: welcome, booking reminder and no-show basics.) You set the rhythm once with ZenTechDev; the CRM does the chasing.',
    'Follow-up autopilot (Studio OS, Plan 3) chup ho gaye leads ke liye full follow-up sequences automatically chalata hai — quotation ke baad, chat ke baad, held date expire hone se pehle — aur reply ya opt-out aate hi ruk jaata hai. (Plan 2 mein Follow-up LITE milta hai: welcome, booking reminder aur no-show basics.) Rhythm ek baar ZenTechDev ke saath set karo; peeche padne ka kaam CRM karega.',
    3
  ),
  e(
    'lead-score',
    'Lead scoring',
    [
      'lead score',
      'lead scoring',
      'hot lead',
      'priority lead',
      'kaunsi lead pehle',
    ],
    'Lead scoring (Studio OS, Plan 3) ranks leads hot/warm/cold from their behaviour — replies, budget shared, date urgency, quotation opened — so you call the most likely buyers first instead of working the list top to bottom.',
    'Lead scoring (Studio OS, Plan 3) leads ko unke behaviour se hot/warm/cold rank karta hai — replies, budget bataya, date ki urgency, quotation khola — taaki aap sabse zyada chance wale buyers ko pehle call karo, list upar se neeche ghisne ke bajaye.',
    3
  ),
  e(
    'reviews',
    'Reviews & referrals',
    [
      'review',
      'reviews',
      'google review',
      'feedback maango',
      'rating',
      'referral',
      'refer karo',
    ],
    'Reviews (Studio OS, Plan 3) asks happy customers for a review automatically after the event/service, on WhatsApp, with your review link — timed when they are happiest, without you remembering to ask each time — and it can also ask happy customers to refer friends, turning one booking into the next lead.',
    'Reviews (Studio OS, Plan 3) event/service ke baad khush customers se automatically WhatsApp par review maangta hai, aapke review link ke saath — sahi time par, bina aapko har baar yaad karke maange — aur khush customers se doston ko refer karne ko bhi keh sakta hai, ek booking se agli lead ban jaati hai.',
    3
  ),
  e(
    'event-ops',
    'Event operations',
    [
      'event ops',
      'event operations',
      'event checklist',
      'vendor',
      'team task',
      'event day',
    ],
    "Event operations (Studio OS, Plan 3) keeps each event's checklist, vendors, team tasks and timeline in one place in the CRM, so event-day coordination does not live in scattered chats and calls.",
    'Event operations (Studio OS, Plan 3) har event ki checklist, vendors, team tasks aur timeline CRM mein ek jagah rakhta hai, taaki event-day coordination bikhri chats aur calls mein na ghume.',
    3
  ),
  e(
    'roi',
    'ROI reports',
    [
      'roi',
      'report',
      'ads result',
      'kitna fayda',
      'revenue report',
      'lead source',
    ],
    'ROI reports (Studio OS, Plan 3) show where bookings and revenue came from — WhatsApp, Instagram, ads, referrals — so you can see which channel actually pays and put effort/money there.',
    'ROI reports (Studio OS, Plan 3) dikhate hain bookings aur revenue kahan se aaya — WhatsApp, Instagram, ads, referrals — taaki pata chale kaunsa channel asal mein paisa deta hai aur effort/paisa wahi lage.',
    3
  ),
  e(
    'client-portal',
    'Client portal',
    ['portal', 'client portal', 'customer link', 'client login'],
    "Client portal (Studio OS, Plan 3) gives each booked customer a private link to see their quotation, payments, dates and event details — fewer 'bhaiya, update kya hai?' calls, everything self-serve for the customer.",
    "Client portal (Studio OS, Plan 3) har booked customer ko ek private link deta hai jahan wo apni quotation, payments, dates aur event details dekh sakta hai — 'bhaiya, update kya hai?' wali calls kam, sab customer ke liye self-serve.",
    3
  ),
  e(
    'missed-call',
    'Missed-call recovery',
    ['missed call', 'miss call', 'call miss', 'phone nahi uthaya', 'call back'],
    "Missed-call recovery (Studio OS, Plan 3): when a customer's call is missed, the CRM automatically sends them a WhatsApp message so the enquiry is not lost, and logs it as a lead to call back.",
    'Missed-call recovery (Studio OS, Plan 3): customer ki call miss ho jaaye to CRM automatically unhe WhatsApp message bhej deta hai taaki enquiry khoye nahi, aur use call-back lead ke roop mein log kar deta hai.',
    3
  ),
  e(
    'reactivation',
    'Reactivation',
    [
      'reactivation',
      'old leads',
      'purane leads',
      'dead leads',
      'win back',
      'dobara jagao',
    ],
    'Reactivation (Studio OS, Plan 3) runs campaigns to old/quiet leads and past customers — seasonal offers, date reminders, check-ins — to bring bookings out of the list you already have, respecting opt-outs.',
    'Reactivation (Studio OS, Plan 3) purane/chup leads aur past customers ke liye campaigns chalata hai — seasonal offers, date reminders, check-ins — taaki jo list aapke paas pehle se hai, usi se bookings niklein, opt-outs ka respect karke.',
    3
  ),
  e(
    'multi-language',
    'Multi-language',
    [
      'multi language',
      'multi-language',
      'language',
      'hindi mein reply',
      'gujarati',
      'marathi',
      'bhasha',
    ],
    'Multi-language (Studio OS, Plan 3): the AI assistant replies to customers in their language, so enquiries are not lost just because the customer wrote in Hindi or another language instead of English.',
    'Multi-language (Studio OS, Plan 3): AI assistant customers ko unhi ki bhasha mein reply karta hai, taaki enquiry sirf isliye na khoye ki customer ne English ke bajaye Hindi ya kisi aur bhasha mein likha.',
    3
  ),
  e(
    'plans-compare',
    'Plan 1 vs 2 vs 3',
    [
      'plan 1',
      'plan 2',
      'plan 3',
      'plans',
      'difference',
      'fark',
      'which plan',
      'mera plan',
      'upgrade',
      'features list',
    ],
    'Plan 1 is basic capture: website + WhatsApp & Instagram instant replies, the inbox, and basic contacts — leads come in and get answered fast. Plan 2 adds qualification, calendar booking, Follow-up LITE (welcome / reminder / no-show), pipelines and broadcasts — leads get qualified, booked and organised. Plan 3 (Studio OS) is the full money-and-operations suite: quotations, payments, date holds, full follow-up autopilot sequences, lead scoring, missed-call recovery, reviews & referrals, event ops, ROI & Meta Ads dashboard, reactivation, client portal and multi-language. To upgrade, contact ZenTechDev — they switch your account plan for you.',
    'Plan 1 basic capture hai: website + WhatsApp & Instagram instant replies, inbox, aur basic contacts — leads aate hain aur turant jawab milta hai. Plan 2 mein qualification, calendar booking, Follow-up LITE (welcome / reminder / no-show), pipelines aur broadcasts judte hain — leads qualify, book aur organise hote hain. Plan 3 (Studio OS) full money-and-operations suite hai: quotations, payments, date holds, full follow-up autopilot sequences, lead scoring, missed-call recovery, reviews & referrals, event ops, ROI & Meta Ads dashboard, reactivation, client portal aur multi-language. Upgrade ke liye ZenTechDev se baat karo — wo aapke account ka plan switch kar denge.'
  ),
  e(
    'settings-profile',
    'Settings & profile',
    [
      'settings',
      'profile',
      'name change',
      'photo',
      'team member',
      'add member',
      'logout',
      'sign out',
    ],
    'Settings (last item in the menu) holds your profile, team members and account preferences. API/connection settings are deliberately not there — ZenTechDev manages those in the locked ZenDev area. If a teammate cannot log in or needs access, add them from Settings or ask support.',
    'Settings (menu ka last item) mein aapki profile, team members aur account preferences hain. API/connection settings jaan-bujh kar wahan nahi hain — wo ZenTechDev locked ZenDev area mein manage karta hai. Teammate login na kar paaye ya access chahiye to Settings se add karo ya support se bolo.'
  ),
  e(
    'not-working',
    'Something not working',
    [
      'not working',
      'kaam nahi',
      'error',
      'bug',
      'message nahi ja raha',
      'message nahi aa raha',
      'slow',
      'load nahi',
      'blank',
    ],
    "Quick checks first: refresh/reopen the CRM, check your internet, and confirm the customer's number is correct with country code. If WhatsApp messages are not sending or arriving, or Instagram DMs stopped, that is usually a connection issue ZenTechDev must fix from the locked setup — describe exactly what you tapped and what you saw, and if this does not solve it, tap 'Not solved' below and the support team gets a ticket with your details.",
    "Pehle quick checks: CRM refresh/dobara kholo, internet check karo, aur customer ka number country code ke saath sahi hai ya nahi dekho. WhatsApp messages jaa/aa nahi rahe, ya Instagram DMs ruk gaye, to ye aam taur par connection issue hota hai jo ZenTechDev ko locked setup se fix karna padta hai — exact batao kya tap kiya aur kya dikha, aur isse solve na ho to neeche 'Not solved' tap karo, support team ko aapki details ke saath ticket mil jaayega."
  ),
  e('login','Login & password',['login','log in','password','phone login','email login','otp login','forgot password','sign in','account banana','signup'],
    'Log in with your email or phone number plus your password — no OTP is needed. New accounts sign up with name, email, phone and password, then confirm via the email link. Forgot the password? Use the reset link on the login page. If login still fails, check you are using the same email/phone you signed up with, then raise it here.',
    'Email ya phone number + password se login karo — OTP ki zaroorat nahi. Naya account naam, email, phone aur password se banta hai, phir email link se confirm hota hai. Password bhool gaye? Login page par reset link use karo. Phir bhi login na ho to check karo wahi email/phone use kar rahe ho jisse signup kiya tha, phir yahin batao.'),
  e('install-app','Install CRM as app',['install','app install','home screen','pwa','phone par app','download app','add to home'],
    'Install the CRM like an app: on Android Chrome, open the CRM and tap Install / Add to Home screen; on iPhone Safari, tap Share → Add to Home Screen. It then opens full-screen with the ZenTechDev icon, like WhatsApp/Instagram. If an old icon shows a wrong splash, delete it and install again.',
    'CRM ko app ki tarah install karo: Android Chrome mein CRM kholo aur Install / Add to Home screen tap karo; iPhone Safari mein Share → Add to Home Screen. Phir ye full-screen ZenTechDev icon ke saath khulta hai, WhatsApp/Instagram ki tarah. Purana icon galat splash dikhaye to use delete karke dobara install karo.'),
  e('ai-assistant','AI assistant & handover',['ai assistant','auto reply','autoreply','ai reply','human handover','takeover','bot','agent reply','ai band'],
    'The AI assistant replies instantly to new WhatsApp/Instagram enquiries, answers common questions, collects details and (Plan 2+) books calls. You can take over any chat manually at any time — your reply always wins, and the AI steps back. If the AI says something wrong or you want its script changed, tell support the exact wording — AI/agent setup lives in the locked ZenDev area and ZenTechDev updates it for you.',
    'AI assistant nayi WhatsApp/Instagram enquiries ko turant reply karta hai, common sawaalon ke jawab deta hai, details leta hai aur (Plan 2+) calls book karta hai. Aap kabhi bhi chat manually takeover kar sakte ho — aapka reply hamesha final, AI peeche hat jaata hai. AI kuch galat bole ya script badalna ho to exact wording support ko batao — AI/agent setup locked ZenDev area mein hai, ZenTechDev aapke liye update karega.'),
  e('website-leads','Website leads',['website lead','website form','enquiry form','site se lead','landing page'],
    'Enquiries from your website form land directly in the CRM as contacts/leads and can flow into WhatsApp chat with the details already filled — the customer is never asked the same thing twice. New website leads also show on the Dashboard and in Notifications.',
    'Website form ki enquiries seedha CRM mein contacts/leads ban kar aati hain aur details bhare hue WhatsApp chat mein ja sakti hain — customer se wahi baat dobara nahi poochhi jaati. Naye website leads Dashboard aur Notifications mein bhi dikhte hain.'),
  e('team-roles','Team & roles',['team','role','owner','admin','agent role','viewer','staff access','employee add'],
    'Team members are added from Settings with a role: owner/admin manage everything, agents work chats and leads, viewers only look. Give each staff member their own login — never share one password. To remove someone who left, delete their access from Settings immediately.',
    'Team members Settings se role ke saath add hote hain: owner/admin sab manage karte hain, agents chats aur leads sambhalte hain, viewers sirf dekhte hain. Har staff ko apna login do — ek password share mat karo. Jo chala gaya, uska access Settings se turant hata do.'),
  e('plan-switch','Change my plan',['plan change','plan switch','downgrade','plan badlo','plan upgrade karna'],
    'Only ZenTechDev switches your account plan (Plan 1 ↔ 2 ↔ 3) from the locked developer area — clients cannot switch it themselves, so nobody can accidentally unlock or lose features. Tell us here which plan you want and the team will switch your account; features update immediately after.',
    'Aapke account ka plan (Plan 1 ↔ 2 ↔ 3) sirf ZenTechDev locked developer area se switch karta hai — client khud switch nahi kar sakta, taaki galti se features unlock ya band na hon. Yahan bata do kaunsa plan chahiye, team account switch kar degi; features turant update ho jaayenge.'),
  e('support-ticket','Support ticket',['support','ticket','help chahiye','complaint','problem report','team se baat'],
    'I answer first. If my answer does not solve it, tap Not solved and I create a support ticket with your question for the ZenTechDev team — a human takes it from there. WhatsApp is only a fallback link on that card.',
    'Main pehle jawab deta hoon. Jawab se solve na ho to Not solved tap karo, main aapke sawaal ke saath ZenTechDev team ke liye support ticket bana dunga — wahan se human sambhal lega. WhatsApp us card par sirf fallback link hai.'),
  e('search-filter','Search & filters',['search','filter','dhoondo','find lead','unread filter'],
    'Use search at the top of Inbox/Contacts to find a customer by name or number, and All/Unread chips in the inbox to see only chats waiting for a reply. Tags on contacts filter audiences for broadcasts and pipeline views.',
    'Inbox/Contacts ke upar search se customer ko naam ya number se dhoondo, aur inbox ke All/Unread chips se sirf reply-waiting chats dekho. Contacts par tags broadcast audience aur pipeline views filter karte hain.'),
  e('duke-commands','Duke commands',['command','duke can','what can you do','tum kya kar sakte','action','khud karo','mere liye karo'],
    'Say "full check karo" for a full system scan, "fix karo" to diagnose the screen error, "ticket banao" to escalate. I can act from this chat: "Open Instagram", "Search contact Rahul", "Create contact Rahul 9876543210", "Create deal Wedding booking 15999", "Create broadcast draft Diwali offer", "Create automation draft Welcome reply", "Assign this chat to me", "Resolve this chat", or ask "What is on my screen?". I always ask Confirm before creating, assigning or resolving, and I never send broadcasts or delete anything from chat.',
    '"full check karo" bolo poore system scan ke liye, "fix karo" screen error diagnose karne ke liye, "ticket banao" escalate karne ke liye. Main is chat se kaam kar sakta hoon: "Instagram kholo", "Search contact Rahul", "Create contact Rahul 9876543210", "Create deal Wedding booking 15999", "Broadcast draft banao Diwali offer", "Automation draft banao Welcome reply", "Ye chat mujhe assign karo", "Chat resolve karo", ya poochho "Screen par kya hai?". Create/assign/resolve se pehle main hamesha Confirm poochhta hoon, aur chat se broadcast bhejna ya delete kabhi nahi karta.'),
  e('screen-error','Error on screen',['error dikh','screen error','ye error','problem aa','issue aa','kuch galat','something wrong','failed dikh'],
    'Tell me the exact error text on screen (or ask "What is on my screen?" — I can see visible errors and counts on your current page). Common fixes: refresh once, check you are on the right tab, and check the 24-hour WhatsApp window for message failures. If it stays, tap Not solved and I will ticket it with the screen details for the team.',
    'Screen par jo exact error likha hai wo batao (ya poochho "Screen par kya hai?" — main aapke current page ke visible errors aur counts dekh sakta hoon). Aam fix: ek baar refresh, sahi tab check karo, aur message fail ho to 24-ghante WhatsApp window dekho. Phir bhi rahe to Not solved tap karo, main screen details ke saath team ko ticket bana dunga.'),
  e('failed-message','Failed message',['message failed','failed message','msg failed','message fail','msg fail','why failed','failed why','not delivered','undelivered','message nahi gaya','send fail','delivery fail','red tick','message atka','fail kyun','kyun fail'],
    'A failed WhatsApp message usually means: the 24-hour window closed (use an approved template), the number is not on WhatsApp, the customer opted out, or the business number is restricted. Open the chat and read the failure note under the message. Do not keep resending — that can hurt the number. If many messages fail together, ticket it here immediately.',
    'Failed WhatsApp message ka matlab aam taur par: 24-ghante window band (approved template use karo), number WhatsApp par nahi hai, customer ne opt-out kiya, ya business number restricted hai. Chat khol kar message ke neeche failure note padho. Baar-baar resend mat karo — number ko nuksaan ho sakta hai. Bahut messages ek saath fail hon to yahin turant ticket karo.'),
  e('business-account-locked','Business account locked',['business account locked','account locked','locked account','waba locked','number locked','account restricted','restricted account','131031'],
    'The message failed because Meta has locked the WhatsApp Business Account (WABA) — outbound messages are blocked by Meta, this is not a CRM or internet problem. Incoming messages can still arrive, but nothing can be sent from this number until Meta unlocks it or ZenTechDev moves you to a clean business account/number. Do not keep resending. Tap Not solved and I will ticket this to ZenTechDev immediately with the screen error — unlocking/appeal or switching the account is done by the ZenTechDev team, not from CRM settings.',
    'Message isliye fail hua kyunki Meta ne WhatsApp Business Account (WABA) lock kar diya hai — outbound messages Meta ne block kiye hain, ye CRM ya internet ki problem nahi hai. Incoming messages aa sakte hain, lekin is number se kuch bheja nahi ja sakta jab tak Meta unlock na kare ya ZenTechDev aapko clean business account/number par na le jaaye. Baar-baar resend mat karo. Not solved tap karo, main screen error ke saath ZenTechDev ko turant ticket bana dunga — unlock/appeal ya account switch ZenTechDev team karti hai, CRM settings se nahi hota.'),
  e('assign-resolve','Assign / resolve chat',['assign','resolve','chat band','unassigned','kis ko du','agent assign'],
    'In a chat, use Assign to give it to a teammate (or tell me "Assign this chat to me") so two people do not reply together. When the customer is handled, mark Resolved (or tell me "Resolve this chat"); a new customer message reopens it automatically. Unassigned chats on the Dashboard need an owner first.',
    'Chat mein Assign se use teammate ko do (ya mujhe bolo "Ye chat mujhe assign karo") taaki do log ek saath reply na karein. Customer handle ho jaye to Resolved mark karo (ya bolo "Chat resolve karo"); naya customer message use khud reopen kar dega. Dashboard par Unassigned chats ko pehle owner chahiye.'),
  e('notifications','Notifications',['notification','alert','bell','naya lead alert','hot lead alert'],
    'Notifications (bell) alert you to new leads, hot/qualified leads, failed messages and booking updates. Tap a notification to jump to that chat or lead. If alerts feel late, keep the CRM installed/open and check phone notification permission for the browser/app.',
    'Notifications (bell) naye leads, hot/qualified leads, failed messages aur booking updates par alert karte hain. Notification tap karo, seedha us chat ya lead par pahunch jaoge. Alerts late lagein to CRM installed/open rakho aur phone mein browser/app ki notification permission check karo.'),
  e('slow-loading','CRM slow / loading',['slow','loading','atak','hang','blank screen','white screen','khul nahi raha','refresh'],
    'If the CRM feels slow: check internet, close extra tabs, then refresh once. Switching Dashboard/WhatsApp/Instagram should be near-instant after first load. A blank/white screen after an update usually clears by fully closing and reopening the installed app. If one page always hangs, tell me which page and what is on screen — I will ticket it with those details.',
    'CRM slow lage to: internet check karo, extra tabs band karo, phir ek baar refresh karo. Pehle load ke baad Dashboard/WhatsApp/Instagram switch lagbhag turant hona chahiye. Update ke baad blank/white screen aaye to installed app poori tarah band karke dobara kholo. Ek hi page hamesha atke to batao kaunsa page hai aur screen par kya hai — main un details ke saath ticket bana dunga.'),
  e('login-issue','Login problem',['login','password bhool','sign in','otp nahi','account locked','login nahi ho raha'],
    'Login uses your email or phone plus password (no OTP). If the password is rejected, use Forgot password on the login screen and set a new one from the email link. Never share your password or any code in chat — not even with me. If the account itself shows locked/restricted, ticket it here.',
    'Login email ya phone + password se hota hai (OTP nahi). Password reject ho to login screen par Forgot password se email link se naya set karo. Apna password ya koi code chat mein kabhi share mat karo — mujhe bhi nahi. Account hi locked/restricted dikhe to yahin ticket karo.'),
  e('booking-calendar','AI booking / calendar',['booking','calendar','appointment','call book','date book','meeting book','slot'],
    'On Plan 2+, the AI collects name, event type, date, location, guests and budget on WhatsApp/Instagram, checks availability, and books the call/meeting on Google Calendar with a WhatsApp confirmation and reminder. You get a CRM alert for every booking; final confirmation always stays with you. If bookings stop appearing, ticket it with the customer number and date.',
    'Plan 2+ par AI WhatsApp/Instagram par naam, event type, date, location, guests aur budget leta hai, availability check karta hai, aur Google Calendar par call/meeting book karke WhatsApp confirmation + reminder bhejta hai. Har booking par aapko CRM alert milta hai; final confirmation hamesha aapke paas rehti hai. Bookings aana band ho jayein to customer number aur date ke saath ticket karo.', 2),
  e('ads-roi','Meta Ads / ROI',['meta ads','roi','ad spend','ads dashboard','lead source','campaign result'],
    'The Meta Ads tab shows ad spend, leads and cost per lead (read-only), and on Plan 3 the ROI dashboard combines WhatsApp, Instagram, Meta Ads, website and other lead sources in one view. Connecting/reconnecting the ad account is done by ZenTechDev — if it shows disconnected or zero while ads are running, ticket it here.',
    'Meta Ads tab ad spend, leads aur cost per lead dikhata hai (read-only), aur Plan 3 par ROI dashboard WhatsApp, Instagram, Meta Ads, website aur baaki lead sources ek view mein jodta hai. Ad account connect/reconnect ZenTechDev karta hai — disconnected ya zero dikhe jabki ads chal rahe hon, to yahin ticket karo.', 3),
  e('agents-page','AI Agents page',['agents','ai agents','agent page','bot settings','knowledge base','ai training','ai sikhao'],
    'Agents is where the AI assistant behaviour is reviewed: what it answers, its knowledge, handover rules and usage. The actual AI/API setup is managed by ZenTechDev in locked ZenDev — if the AI answers wrong, give me the exact wrong reply and correct wording, say "ticket banao", and the team retrains it. Test after every change from another phone.',
    'Agents mein AI assistant ka behaviour review hota hai: kya jawab deta hai, uski knowledge, handover rules aur usage. Asli AI/API setup ZenTechDev locked ZenDev mein manage karta hai — AI galat jawab de to exact galat reply aur sahi wording mujhe batao, "ticket banao" bolo, team retrain kar degi. Har change ke baad dusre phone se test karo.'),
  e('flows','Flows',['flow','flows','chatbot flow','menu flow','button flow','flow runs','flow band'],
    'Flows are step-by-step chat journeys (welcome menu → buttons → collect details → book). A flow only runs when it is active and its trigger matches; check Flows → Runs to see where people drop. I can draft one ("Create automation draft Welcome reply" — inactive), you/ZenTechDev add steps and switch it on. Say "full check karo" and I will report active vs total.',
    'Flows step-by-step chat journeys hain (welcome menu → buttons → details → booking). Flow tabhi chalta hai jab active ho aur trigger match kare; Flows → Runs mein dekho log kahan rukte hain. Main draft bana sakta hoon ("Automation draft banao Welcome reply" — inactive), steps aap/ZenTechDev jod kar on karte ho. "full check karo" bolo, main active vs total bata dunga.'),
  e('automations','Automations',['automation','automations','keyword reply','auto tag','trigger','automation logs','rule band'],
    'Automations react to events: keyword in a message, new contact, tag added, deal stage changed — then reply, tag, assign or notify. Only active automations run; check Automations → Logs for failures. I draft inactive ones on command; never switch on an automation you have not read end-to-end.',
    'Automations events par react karte hain: message mein keyword, naya contact, tag laga, deal stage badla — phir reply, tag, assign ya notify. Sirf active automations chalte hain; Automations → Logs mein failures dekho. Main command par inactive draft bana deta hoon; jo automation poora padha nahi, use on kabhi mat karo.'),
  e('quick-replies','Quick replies',['quick reply','quick replies','canned','ready reply','shortcut reply'],
    'Quick replies are saved ready-made answers (price list, location, timings) you insert in one tap inside a chat — faster and consistent. Keep them short and updated; an old price in a quick reply is the most common mistake.',
    'Quick replies saved ready-made jawab hain (price list, location, timings) jo chat mein ek tap mein lag jaate hain — tez aur consistent. Inhe chhota aur updated rakho; quick reply mein purana price sabse aam galti hai.'),
  e('studio-tabs','Studio OS tabs',['studio tabs','quotations tab','payments tab','dates tab','follow-ups tab','leads tab','reviews tab','events tab','roi tab','client portal link'],
    'Studio OS (Plan 3) tabs: Quotations (build/send, client portal link button on each quote), Payments (advance/balance/due), Dates (holds with expiry), Follow-ups (autopilot sequences), Leads (score/hot alerts), Reviews (ask + referral), Events (ops checklist), ROI (all channels: WhatsApp, Instagram, Meta Ads, website). Public portal/quote links stop working if the account drops below Plan 3.',
    'Studio OS (Plan 3) tabs: Quotations (banao/bhejo, har quote par client portal link button), Payments (advance/balance/due), Dates (expiry ke saath holds), Follow-ups (autopilot sequences), Leads (score/hot alerts), Reviews (maango + referral), Events (ops checklist), ROI (saare channels: WhatsApp, Instagram, Meta Ads, website). Account Plan 3 se neeche gaya to public portal/quote links band ho jaate hain.', 3),
  e('api-keys','API keys & integrations',['api','api key','integration','webhook','zapier','website connect','crm connect'],
    'API keys and integrations live only in the locked ZenDev area — ZenTechDev connects and manages APIs for every client account, they are never in Settings. Need a website/form/other tool connected? Tell me what and where leads should land, say "ticket banao", and the team wires it. Never paste an API key in chat.',
    'API keys aur integrations sirf locked ZenDev area mein hain — har client account ki APIs ZenTechDev connect aur manage karta hai, Settings mein kabhi nahi. Website/form/kisi tool ko jodna hai? Batao kya hai aur leads kahan aane chahiye, "ticket banao" bolo, team jod degi. API key chat mein kabhi paste mat karo.'),
  e('team-invite','Team invite & roles',['invite','invitation','team add','staff add','member add','role change','employee'],
    'Invite teammates from Settings with their own login and role (owner/admin/agent/viewer). Never share one password. When someone leaves, remove their access the same day. Assign chats to named teammates from the inbox or tell me "Assign this chat to <name>".',
    'Teammates ko Settings se apne login aur role ke saath invite karo (owner/admin/agent/viewer). Ek password share kabhi mat karo. Koi chala jaaye to usi din access hata do. Chats inbox se assign karo ya mujhe bolo "Ye chat <naam> ko assign karo".'),
  e('media-files','Media & files',['photo bhejo','image send','pdf bhejo','document send','media','file send','catalogue bhejo'],
    'In a chat you can send photos, PDFs and documents with the attachment button; keep files small so they deliver fast on weak networks. For price lists/catalogues, a template with a document header works outside the 24-hour window too — ZenTechDev sets that template up.',
    'Chat mein attachment button se photo, PDF aur document bhej sakte ho; file chhoti rakho taaki kamzor network par bhi jaldi jaaye. Price list/catalogue ke liye document-header template 24-ghante window ke bahar bhi kaam karta hai — wo template ZenTechDev set up karta hai.'),
  e('health-check','Full system check',['full check','system check','sab check','kya chal raha','health','status batao','channel status','funnel status'],
    'Say "full check karo" and I scan every channel (WhatsApp, Instagram, Meta Ads), the funnel (contacts, open deals, follow-ups due) and every element (AI, automations, flows, broadcasts, notifications, tickets) — running, attention, blocked or not set up, each with the solution and the exact command to say next. "WhatsApp status" checks one channel.',
    '"full check karo" bolo aur main har channel (WhatsApp, Instagram, Meta Ads), funnel (contacts, open deals, follow-ups due) aur har element (AI, automations, flows, broadcasts, notifications, tickets) scan kar dunga — chal raha hai, dhyaan chahiye, blocked hai ya setup nahi, har ek ke solution aur agle command ke saath. "WhatsApp status" ek channel check karta hai.'),

];

const HINGLISH_MARKERS = [
  'kaise',
  'kya',
  'hai',
  'hain',
  'mera',
  'meri',
  'mujhe',
  'nahi',
  'nahin',
  'chahiye',
  'batao',
  'bata',
  'karo',
  'karna',
  'kaam',
  'bhejo',
  'bhejna',
  'dikha',
  'dikh',
  'raha',
  'rahi',
  'hoga',
  'hogi',
  'wala',
  'wali',
  'kyun',
  'kyu',
  'kab',
  'kahan',
  'kaun',
  'aapka',
  'aapki',
  'hum',
  'bhai',
  'mat',
  'lagao',
  'khol',
  'band',
  'chalu',
  'samjhao',
  'samajh',
  'fark',
  'kitna',
];

/** Simple Hinglish auto-detect: Devanagari script or marker words. */
export function detectLang(text: string): HelpLang {
  if (/[ऀ-ॿ]/.test(text)) return 'hinglish';
  const words = new Set(tokenize(text));
  let hits = 0;
  for (const m of HINGLISH_MARKERS) if (words.has(m)) hits += 1;
  return hits >= 2 ? 'hinglish' : 'en';
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 1);
}

const STOP = new Set([
  'the',
  'a',
  'an',
  'to',
  'of',
  'in',
  'on',
  'is',
  'are',
  'how',
  'do',
  'does',
  'i',
  'my',
  'me',
  'can',
  'what',
  'where',
  'when',
  'for',
  'and',
  'or',
  'it',
  'this',
  'that',
  'with',
  'from',
  'ko',
  'ka',
  'ki',
  'ke',
  'mein',
  'se',
  'par',
  'aur',
  'bhi',
  'toh',
  'ye',
  'wo',
  'ek',
]);

function editDistance1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function scoreEntry(
  entry: HelpEntry,
  question: string,
  tokens: string[]
): number {
  const q = ` ${question.toLowerCase()} `;
  let score = 0;
  for (const kw of entry.keywords) {
    if (kw.includes(' ')) {
      if (q.includes(kw)) score += 4; // phrase match = strong signal
    } else if (
      tokens.includes(kw) ||
      tokens.includes(`${kw}s`) ||
      (kw.endsWith('s') && tokens.includes(kw.slice(0, -1))) ||
      (kw.length >= 5 && tokens.some((t) => t.length >= 5 && editDistance1(t, kw)))
    ) {
      score += 2;
    }
  }
  for (const t of tokenize(entry.title)) {
    if (!STOP.has(t) && tokens.includes(t)) score += 1.5;
  }
  return score;
}

function lockedNote(entry: HelpEntry, plan: PlanTier, lang: HelpLang): string {
  if ((entry.minPlan ?? 1) <= plan) return '';
  return lang === 'hinglish'
    ? `\n\nNote: ye feature Plan ${entry.minPlan} mein unlock hota hai — aapka account abhi Plan ${plan} par hai. Upgrade ke liye ZenTechDev se baat karo, wo account switch kar denge.`
    : `\n\nNote: this feature unlocks on Plan ${entry.minPlan} — your account is currently on Plan ${plan}. Contact ZenTechDev to upgrade and they will switch your account.`;
}

const UNSURE: Record<HelpLang, string> = {
  en: "I am not fully sure about that one, so I do not want to guess. Tap 'Not solved' below and I will create a support ticket for the ZenTechDev team with your question — a human will take it from there. You can also rephrase, or ask me about Dashboard, WhatsApp, Instagram, contacts, pipelines, broadcasts, notifications, ads, booking or Studio OS.",
  hinglish:
    "Is sawaal par main poori tarah sure nahi hoon, to guess nahi karna chahta. Neeche 'Not solved' tap karo, main ZenTechDev team ke liye aapke sawaal ke saath support ticket bana dunga — wahan se human sambhal lega. Chaaho to sawaal dusre shabdon mein pooch lo, ya Dashboard, WhatsApp, Instagram, contacts, pipelines, broadcasts, notifications, ads, booking ya Studio OS ke baare mein poochho.",
};

/**
 * Answer a help question from the local knowledge base.
 * Plan-aware, language-aware, and honest about low confidence.
 */
export function answerHelp(
  question: string,
  opts: {
    plan?: number | null;
    lang?: HelpLang;
    screen?: import('./screen-context').ScreenContext | null;
  } = {}
): HelpAnswer {
  const plan = normalizePlanTier(opts.plan ?? 1);
  const lang = opts.lang ?? detectLang(question);
  const tokens = tokenize(question).filter((t) => !STOP.has(t));

  let best: HelpEntry | null = null;
  let bestScore = 0;
  for (const entry of HELP_KNOWLEDGE) {
    const s = scoreEntry(entry, question, tokens);
    if (s > bestScore) {
      bestScore = s;
      best = entry;
    }
  }

  // Direct screen diagnosis: if a visible error is captured and the
  // question is about failure/screen, answer from the exact error —
  // never fall through to the unsure fallback.
  const scrErr = (opts.screen?.errors ?? []).join(' | ');
  const asksFailure = /fail|not delivered|undelivered|error|screen|kyun|why|nahi gaya|locked/i.test(question);
  if (scrErr && asksFailure) {
    const lockedHit = /business account (has been )?locked|account locked|131031/i.test(scrErr);
    const entry = HELP_KNOWLEDGE.find((x) => x.id === (lockedHit ? 'business-account-locked' : 'failed-message'))!;
    const diag = diagnoseError(scrErr, lang);
    const cite = lang === 'hinglish'
      ? `Aap ${opts.screen!.page} par ho aur screen par saaf dikh raha hai: "${opts.screen!.errors[0]}". `
      : `You are on ${opts.screen!.page} and I can see it on your screen: "${opts.screen!.errors[0]}". `;
    return {
      answer: cite + (diag ? `${diag.cause} ${diag.solution}` : entry.answer[lang]),
      lang, plan, confidence: 0.95, matchedId: entry.id, escalate: false,
      escalationUrl: escalationUrl(question, lang), source: 'local',
    };
  }

  // Normalise: a single strong phrase (4) or two keyword hits (4)
  // is a confident match; one weak hit (<=2) is not.
  const confidence = Math.min(1, bestScore / 6);
  const escalate = !best || confidence < ESCALATE_BELOW;

  // Screen-aware prefix: visible error/counts on the current page.
  let screenPrefix = '';
  const scr = opts.screen;
  if (scr && (scr.errors.length || scr.counts.length)) {
    const bits: string[] = [];
    if (scr.errors.length)
      bits.push(
        (lang === 'hinglish'
          ? `Aap abhi ${scr.page} par ho aur screen par ye dikh raha hai: "${scr.errors[0]}". `
          : `You are on ${scr.page} and I can see this on screen: "${scr.errors[0]}". `)
      );
    else if (scr.counts.length)
      bits.push(
        (lang === 'hinglish'
          ? `Aap abhi ${scr.page} par ho (${scr.counts.join(', ')}). `
          : `You are on ${scr.page} (${scr.counts.join(', ')}). `)
      );
    screenPrefix = bits.join('');
  }

  return {
    answer: screenPrefix + (escalate
      ? UNSURE[lang]
      : best!.answer[lang] + lockedNote(best!, plan, lang)),
    lang,
    plan,
    confidence: escalate ? confidence : Math.max(confidence, 0.4),
    matchedId: escalate ? null : best!.id,
    escalate,
    escalationUrl: escalationUrl(question, lang),
    source: 'local',
  };
}

/** Starter suggestion chips shown in the empty chat. */
export const HELP_SUGGESTIONS: Record<HelpLang, string[]> = {
  en: [
    'How does Instagram comment-to-DM work?',
    'Any comment vs specific keywords?',
    'Plan 1 vs 2 vs 3 — what is the difference?',
    'How do broadcasts work?',
    'What is ZenDev? It is locked',
  ],
  hinglish: [
    'Instagram comment-to-DM kaise kaam karta hai?',
    'Any comment vs specific keywords mein fark?',
    'Plan 1, 2, 3 mein kya fark hai?',
    'Broadcast kaise bhejte hain?',
    'ZenDev locked kyun hai?',
  ],
};
