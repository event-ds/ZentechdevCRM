/**
 * Duke full-power health engine: every channel, funnel stage and
 * CRM element — running / attention / blocked / not set up —
 * with a plain solution and the exact command to say next.
 * Pure functions; the API route supplies the live snapshot.
 */
export type HealthStatus = 'running' | 'attention' | 'blocked' | 'not_setup' | 'unknown';
export interface HealthCheck {
  id: string;
  area: 'channel' | 'funnel' | 'element';
  name: string;
  status: HealthStatus;
  detail: { en: string; hinglish: string };
  solution: { en: string; hinglish: string };
  command?: string;
}
export interface HealthSnapshot {
  plan: number;
  whatsapp: { configured: boolean | null; status?: string | null; failed7d: number | null; lastError?: string | null; openChats: number | null; unassigned: number | null; unread: number | null };
  instagram: { connected: boolean | null; activeRules: number | null; failedEvents7d: number | null };
  metaAds: { connected: boolean | null };
  ai: { configured: boolean | null; active: boolean | null; autoReply: boolean | null };
  automations: { total: number | null; active: number | null };
  flows: { total: number | null; active: number | null };
  broadcasts: { drafts: number | null; failedRecipients7d: number | null };
  funnel: { contacts: number | null; openDeals: number | null; followupsDue: number | null };
  system: { unreadNotifications: number | null; openTickets: number | null };
}

const c = (id: string, area: HealthCheck['area'], name: string, status: HealthStatus,
  en: string, hi: string, sen: string, shi: string, command?: string): HealthCheck =>
  ({ id, area, name, status, detail: { en, hinglish: hi }, solution: { en: sen, hinglish: shi }, command });

export function evaluateHealth(s: HealthSnapshot): HealthCheck[] {
  const out: HealthCheck[] = [];
  const locked = /locked|131031/i.test(s.whatsapp.lastError ?? '');
  out.push(c('whatsapp', 'channel', 'WhatsApp',
    s.whatsapp.configured === null ? 'unknown' : !s.whatsapp.configured ? 'not_setup' : locked ? 'blocked' : (s.whatsapp.failed7d ?? 0) > 0 ? 'attention' : 'running',
    locked ? `Outbound blocked: ${s.whatsapp.lastError}` : s.whatsapp.configured ? `Connected. Failed (7d): ${s.whatsapp.failed7d ?? '?'}. Open chats: ${s.whatsapp.openChats ?? '?'}, unassigned: ${s.whatsapp.unassigned ?? '?'}, unread: ${s.whatsapp.unread ?? '?'}.` : 'No WhatsApp number connected.',
    locked ? `Outbound band hai: ${s.whatsapp.lastError}` : s.whatsapp.configured ? `Connected hai. Failed (7 din): ${s.whatsapp.failed7d ?? '?'}. Open chats: ${s.whatsapp.openChats ?? '?'}, unassigned: ${s.whatsapp.unassigned ?? '?'}, unread: ${s.whatsapp.unread ?? '?'}.` : 'WhatsApp number connect nahi hai.',
    locked ? 'Meta locked the business account. Do not resend. ZenTechDev must appeal or move to a clean account — say "ticket banao" and I will escalate with this error.' : (s.whatsapp.unassigned ?? 0) > 0 ? 'Assign unassigned chats first so no lead waits — open a chat and say "Assign this chat to me".' : 'Nothing needed. Keep replying fast; outside 24h use an approved template.',
    locked ? 'Meta ne business account lock kiya hai. Resend mat karo. ZenTechDev appeal karega ya clean account par le jayega — "ticket banao" bolo, main is error ke saath escalate kar dunga.' : (s.whatsapp.unassigned ?? 0) > 0 ? 'Pehle unassigned chats assign karo taaki lead wait na kare — chat kholo aur bolo "Ye chat mujhe assign karo".' : 'Kuch nahi chahiye. Jaldi reply karte raho; 24 ghante ke bahar approved template use karo.',
    locked ? 'ticket banao' : 'Open WhatsApp'));
  out.push(c('instagram', 'channel', 'Instagram',
    s.instagram.connected === null ? 'unknown' : !s.instagram.connected ? 'not_setup' : (s.instagram.activeRules ?? 0) === 0 ? 'attention' : (s.instagram.failedEvents7d ?? 0) > 0 ? 'attention' : 'running',
    s.instagram.connected ? `Connected. Active comment-to-DM rules: ${s.instagram.activeRules ?? '?'}. Failed triggers (7d): ${s.instagram.failedEvents7d ?? '?'}.` : 'Instagram not connected.',
    s.instagram.connected ? `Connected hai. Active comment-to-DM rules: ${s.instagram.activeRules ?? '?'}. Failed triggers (7 din): ${s.instagram.failedEvents7d ?? '?'}.` : 'Instagram connect nahi hai.',
    !s.instagram.connected ? 'ZenTechDev connects Instagram from the locked setup — say "ticket banao".' : (s.instagram.activeRules ?? 0) === 0 ? 'No active rule means comments get no DM. Open Instagram → Rules and activate Any-comment or keyword rule.' : 'Check Trigger Log after posting a reel to confirm DMs fire.',
    !s.instagram.connected ? 'Instagram ZenTechDev locked setup se connect karta hai — "ticket banao" bolo.' : (s.instagram.activeRules ?? 0) === 0 ? 'Active rule nahi matlab comments par DM nahi jayega. Instagram → Rules kholo aur Any-comment ya keyword rule on karo.' : 'Reel post karne ke baad Trigger Log check karo ki DM ja raha hai.',
    'Open Instagram'));
  out.push(c('meta-ads', 'channel', 'Meta Ads',
    s.plan < 3 ? 'not_setup' : s.metaAds.connected === null ? 'unknown' : s.metaAds.connected ? 'running' : 'attention',
    s.plan < 3 ? `Ads/ROI dashboard is Plan 3; this account is Plan ${s.plan}.` : s.metaAds.connected ? 'Ad account connected (read-only spend/leads).' : 'Ad account not connected or disconnected.',
    s.plan < 3 ? `Ads/ROI dashboard Plan 3 mein hai; ye account Plan ${s.plan} par hai.` : s.metaAds.connected ? 'Ad account connected hai (read-only spend/leads).' : 'Ad account connect nahi hai ya disconnect hai.',
    s.plan < 3 ? 'Ask ZenTechDev to upgrade the plan to unlock Ads + ROI.' : s.metaAds.connected ? 'Reply to ad leads within minutes.' : 'ZenTechDev reconnects the ad account — say "ticket banao" if ads are running but showing zero.',
    s.plan < 3 ? 'Ads + ROI unlock karne ke liye ZenTechDev se plan upgrade bolo.' : s.metaAds.connected ? 'Ad leads ko minutes mein reply karo.' : 'Ad account ZenTechDev reconnect karta hai — ads chal rahe hon par zero dikhe to "ticket banao" bolo.',
    'Open Meta Ads'));
  out.push(c('ai-agent', 'element', 'AI assistant (auto-reply)',
    s.ai.configured === null ? 'unknown' : !s.ai.configured ? 'not_setup' : s.ai.active && s.ai.autoReply ? 'running' : 'attention',
    s.ai.configured ? `Configured. Active: ${s.ai.active ? 'yes' : 'no'}, auto-reply: ${s.ai.autoReply ? 'on' : 'off'}.` : 'AI assistant not configured.',
    s.ai.configured ? `Configured hai. Active: ${s.ai.active ? 'haan' : 'nahi'}, auto-reply: ${s.ai.autoReply ? 'on' : 'off'}.` : 'AI assistant configure nahi hai.',
    s.ai.active && s.ai.autoReply ? 'Test it: message your number from another phone and watch the instant reply + handover.' : 'AI setup lives in locked ZenDev — tell ZenTechDev the exact script/hours and they switch it on. Say "ticket banao".',
    s.ai.active && s.ai.autoReply ? 'Test karo: dusre phone se apne number par message karo, instant reply + handover dekho.' : 'AI setup locked ZenDev mein hai — exact script/hours ZenTechDev ko batao, wo on kar denge. "ticket banao" bolo.',
    'ticket banao'));
  const auto = (id: string, name: string, t: number | null, a: number | null, page: string) =>
    c(id, 'element', name, t === null ? 'unknown' : t === 0 ? 'not_setup' : (a ?? 0) === 0 ? 'attention' : 'running',
      `${a ?? '?'} of ${t ?? '?'} active.`, `${t ?? '?'} mein se ${a ?? '?'} active hain.`,
      t === 0 ? `None created yet. Say "Create ${id === 'flows' ? 'automation' : id.slice(0, -1)} draft Welcome reply" and I will draft it (inactive) for you.` : (a ?? 0) === 0 ? `All are off — nothing runs automatically. Open ${page}, review steps, then switch on.` : 'Running. Check logs weekly for failed runs.',
      t === 0 ? 'Abhi ek bhi nahi bana. Bolo "Automation draft banao Welcome reply", main draft bana dunga (inactive).' : (a ?? 0) === 0 ? `Sab band hain — kuch automatic nahi chal raha. ${page} kholo, steps check karo, phir on karo.` : 'Chal raha hai. Hafte mein ek baar logs mein failed runs dekho.',
      `Open ${page}`);
  out.push(auto('automations', 'Automations', s.automations.total, s.automations.active, 'Automations'));
  out.push(auto('flows', 'Flows', s.flows.total, s.flows.active, 'Flows'));
  out.push(c('broadcasts', 'element', 'Broadcasts',
    s.broadcasts.drafts === null ? 'unknown' : 'running',
    `Drafts waiting: ${s.broadcasts.drafts ?? '?'}. Failed recipients (7d): ${s.broadcasts.failedRecipients7d ?? '?'}.`,
    `Drafts wait kar rahe hain: ${s.broadcasts.drafts ?? '?'}. Failed recipients (7 din): ${s.broadcasts.failedRecipients7d ?? '?'}.`,
    'Broadcasts send only approved templates to opted-in audiences; I draft, you confirm and send. Say "Create broadcast draft Diwali offer".',
    'Broadcast mein sirf approved template opted-in audience ko jaata hai; main draft banata hoon, aap confirm karke bhejte ho. Bolo "Broadcast draft banao Diwali offer".',
    'Open Broadcasts'));
  out.push(c('funnel', 'funnel', 'Funnel (leads → deals)',
    s.funnel.contacts === null ? 'unknown' : (s.funnel.followupsDue ?? 0) > 0 ? 'attention' : 'running',
    `Contacts: ${s.funnel.contacts ?? '?'}. Open deals: ${s.funnel.openDeals ?? '?'}. Follow-ups due: ${s.funnel.followupsDue ?? '?'}.`,
    `Contacts: ${s.funnel.contacts ?? '?'}. Open deals: ${s.funnel.openDeals ?? '?'}. Follow-ups due: ${s.funnel.followupsDue ?? '?'}.`,
    (s.funnel.followupsDue ?? 0) > 0 ? 'Follow-ups are due — work them today; quiet leads die fast. Open Studio/Pipelines.' : 'Keep every lead moving a stage; a stuck stage is your follow-up list.',
    (s.funnel.followupsDue ?? 0) > 0 ? 'Follow-ups due hain — aaj hi clear karo; chup leads jaldi marte hain. Studio/Pipelines kholo.' : 'Har lead ko stage aage badhate raho; ruka stage hi follow-up list hai.',
    'Open Pipelines'));
  out.push(c('system', 'element', 'Notifications & tickets',
    (s.system.openTickets ?? 0) > 0 ? 'attention' : 'running',
    `Unread notifications: ${s.system.unreadNotifications ?? '?'}. Open support tickets: ${s.system.openTickets ?? '?'}.`,
    `Unread notifications: ${s.system.unreadNotifications ?? '?'}. Open support tickets: ${s.system.openTickets ?? '?'}.`,
    'Tap a notification to jump to that lead/chat. Open tickets are with the ZenTechDev team.',
    'Notification tap karo, seedha us lead/chat par pahunch jaoge. Open tickets ZenTechDev team ke paas hain.',
    'Open Notifications'));
  return out;
}

const ICON: Record<HealthStatus, string> = { running: '✅', attention: '⚠️', blocked: '⛔', not_setup: '⚪', unknown: '❔' };

export function formatHealthReport(checks: HealthCheck[], lang: 'en' | 'hinglish', scope?: string): string {
  const list = scope ? checks.filter((x) => x.id === scope || x.area === scope) : checks;
  const bad = list.filter((x) => x.status === 'blocked' || x.status === 'attention');
  const head = lang === 'hinglish'
    ? `Full check ho gaya — ${list.filter((x) => x.status === 'running').length} chal rahe hain, ${bad.length} par dhyaan chahiye.`
    : `Full check done — ${list.filter((x) => x.status === 'running').length} running, ${bad.length} need attention.`;
  const lines = list.map((x) =>
    `${ICON[x.status]} ${x.name}: ${x.detail[lang]}\n   → ${x.solution[lang]}${x.command ? ` (bolo: "${x.command}")` : ''}`);
  return [head, ...lines].join('\n');
}

/** Diagnose any visible error text into cause + solution. */
export function diagnoseError(text: string, lang: 'en' | 'hinglish'): { cause: string; solution: string; command?: string } | null {
  const t = text.toLowerCase();
  const pick = (en: string, hi: string, sen: string, shi: string, command?: string) =>
    ({ cause: lang === 'hinglish' ? hi : en, solution: lang === 'hinglish' ? shi : sen, command });
  if (/business account (has been )?locked|131031/.test(t))
    return pick('Meta locked the WhatsApp Business Account; outbound is blocked by Meta, not the CRM.', 'Meta ne WhatsApp Business Account lock kiya hai; outbound Meta ne block kiya hai, CRM ne nahi.',
      'Do not resend. Say "ticket banao" — ZenTechDev appeals or moves to a clean account.', 'Resend mat karo. "ticket banao" bolo — ZenTechDev appeal karega ya clean account par le jayega.', 'ticket banao');
  if (/24.hour|re-engagement|outside.*window|131047/.test(t))
    return pick('The 24-hour WhatsApp window closed since the customer last messaged.', 'Customer ke last message ke baad 24-ghante window band ho gayi.',
      'Send an approved template to restart, then chat freely for 24h.', 'Approved template bhejo baat restart karne ke liye, phir 24 ghante free chat karo.', 'Open Broadcasts');
  if (/opted out|opt-out|stop/.test(t))
    return pick('The customer opted out (STOP).', 'Customer ne opt-out kiya hai (STOP).',
      'Never message them again unless they message first and opt back in.', 'Dobara message mat karo jab tak wo khud pehle message karke haan na bole.');
  if (/invalid.*number|not on whatsapp|131026|undeliverable/.test(t))
    return pick('That number is invalid or not on WhatsApp.', 'Wo number galat hai ya WhatsApp par nahi hai.',
      'Verify the number with country code in Contacts, then retry once.', 'Contacts mein country code ke saath number verify karo, phir ek baar retry karo.', 'Open Contacts');
  if (/template.*(reject|not approved|paused)|132000|132001/.test(t))
    return pick('The message template is rejected, paused or not approved by Meta.', 'Message template Meta se reject/paused hai ya approved nahi hai.',
      'Use an approved template; for a new one, ticket the exact wording to ZenTechDev.', 'Approved template use karo; naya chahiye to exact wording ticket karo.', 'ticket banao');
  if (/disconnected|not connected|session expired|token.*(expired|invalid)|oauth/.test(t))
    return pick('A channel connection (WhatsApp/Instagram/Ads) is disconnected or its token expired.', 'Ek channel connection (WhatsApp/Instagram/Ads) disconnect hai ya token expire ho gaya.',
      'Connections are managed in locked ZenDev — say "ticket banao" and ZenTechDev reconnects it.', 'Connections locked ZenDev mein manage hote hain — "ticket banao" bolo, ZenTechDev reconnect karega.', 'ticket banao');
  if (/rate limit|too many|429|131056|pair rate/.test(t))
    return pick('Meta rate-limited sending — too many messages too fast.', 'Meta ne rate-limit lagaya — bahut messages bahut jaldi gaye.',
      'Wait, then send slower in smaller batches. Never blast.', 'Ruko, phir dheere chhote batches mein bhejo. Blast kabhi mat karo.');
  if (/permission|denied|not allowed|403/.test(t))
    return pick('Your role/plan does not allow this action.', 'Aapke role/plan mein ye action allowed nahi hai.',
      'Check Settings → team role, or ask ZenTechDev about plan upgrade.', 'Settings mein team role dekho, ya plan upgrade ke liye ZenTechDev se bolo.', 'Open Settings');
  if (/failed|error|unable/.test(t))
    return pick('Something failed on screen; the exact note above is the reason Meta/CRM reported.', 'Screen par kuch fail hua; upar wala exact note hi Meta/CRM ki di wajah hai.',
      'Do not keep retrying. Say "full check karo" for a system scan, or "ticket banao" with this error.', 'Baar-baar retry mat karo. "full check karo" bolo system scan ke liye, ya is error ke saath "ticket banao".', 'full check karo');
  return null;
}
