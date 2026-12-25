/**
 * Duke action commands parsed from assistant chat (EN + Hinglish).
 * Read/navigate/search run immediately; anything that creates,
 * assigns, resolves, sends or deletes needs explicit confirmation
 * in the chat UI before execution. Sending broadcasts/messages
 * and deleting are never executed by Duke — draft only / escalate.
 */
export type HelpAction =
  | { type: 'navigate'; path: string; label: string }
  | { type: 'search_contacts'; query: string }
  | { type: 'create_contact'; name: string; phone: string }
  | { type: 'create_deal'; title: string; value: number }
  | { type: 'create_broadcast_draft'; name: string }
  | { type: 'create_automation_draft'; name: string }
  | { type: 'assign_conversation'; assignee: string }
  | { type: 'resolve_conversation' }
  | { type: 'screen_status' }
  | { type: 'health_check'; scope?: string }
  | { type: 'fix_issue' }
  | { type: 'create_ticket' }
  | { type: 'send_message'; text: string }
  | { type: 'delete_contact'; query: string }
  | { type: 'mark_notifications_read' };

export const CONFIRM_REQUIRED = new Set([
  'create_contact', 'create_deal', 'create_broadcast_draft',
  'create_automation_draft', 'assign_conversation', 'resolve_conversation',
  // Sending and deleting ALWAYS need an explicit Confirm tap.
  'send_message', 'delete_contact',
]);

const PAGES: [RegExp, string, string][] = [
  [/dashboard|home/, '/dashboard', 'Dashboard'],
  [/whatsapp|inbox|chat(s)?\b/, '/inbox', 'WhatsApp Inbox'],
  [/instagram|insta\b/, '/instagram', 'Instagram'],
  [/contact|customers?|leads?\b/, '/contacts', 'Contacts'],
  [/pipeline|deals?\b/, '/pipelines', 'Pipelines'],
  [/broadcast/, '/broadcasts', 'Broadcasts'],
  [/automation/, '/automations', 'Automations'],
  [/flow/, '/flows', 'Flows'],
  [/notification/, '/notifications', 'Notifications'],
  [/\bads?\b|meta ads/, '/ads', 'Meta Ads'],
  [/studio/, '/studio', 'Studio OS'],
  [/setting/, '/settings', 'Settings'],
];

const clean = (s: string) => s.replace(/["“”']/g, '').replace(/\s+/g, ' ').trim();

export function parseHelpCommand(raw: string): HelpAction | null {
  const text = clean(raw);
  const low = text.toLowerCase();

  if (/^(what('s| is) on (my )?screen|screen (par|pe) kya|ye (error|problem) kya|is error|screen status|kya dikh raha)/.test(low))
    return { type: 'screen_status' };

  // Full-power health: every channel/funnel/element running or not.
  if (/(full check|sab check|system (check|status)|health check|kya chal raha|kya chal rha|funnel check|channel check|status batao|report do)/.test(low)) {
    const scope = /whatsapp/.test(low) ? 'whatsapp' : /instagram|insta/.test(low) ? 'instagram'
      : /ads/.test(low) ? 'meta-ads' : /funnel|lead|deal/.test(low) ? 'funnel' : undefined;
    return { type: 'health_check', scope };
  }
  if (/^(fix|solve|theek|thik|sahi) (karo|kar do|it|this|ye)|^(fix it|solve it|ise theek karo)/.test(low))
    return { type: 'fix_issue' };
  if (/(ticket banao|ticket create|support ticket|team ko bolo|escalate karo)/.test(low))
    return { type: 'create_ticket' };
  if (/(notifications? (read|clear)|notification padh|saaf karo notification)/.test(low))
    return { type: 'mark_notifications_read' };

  // Send message in the OPEN chat — confirm-required, never auto.
  const sm = text.match(/^(?:send|bhejo|bhej do|message bhejo|msg bhejo)\s*[:\-]?\s+(.+)$/i);
  if (sm && !/broadcast/i.test(low)) return { type: 'send_message', text: clean(sm[1]) };

  // Delete contact — confirm-required, exact single match only.
  const dm = text.match(/^(?:delete|hatao|hata do|remove)\s+(?:contact\s+)?(.+)$/i);
  if (dm && /(delete|hata|remove)/.test(low) && !/broadcast|automation|deal/.test(low))
    return { type: 'delete_contact', query: clean(dm[1]) };

  // Create contact: "create contact Rahul 9876543210" / "contact banao Rahul 98..."
  let m = text.match(/(?:create|add|new|banao|bana do|jodo)\s+(?:a\s+)?contact\s+(.+?)\s+(\+?[\d\s-]{10,15})$/i)
    ?? text.match(/contact\s+(?:banao|bana do|add karo|create karo)\s+(.+?)\s+(\+?[\d\s-]{10,15})$/i);
  if (m) return { type: 'create_contact', name: clean(m[1]), phone: m[2].replace(/[\s-]/g, '') };

  m = text.match(/(?:create|add|new|banao|bana do)\s+(?:a\s+)?deal\s+(.+?)(?:\s+(?:of|value|₹|rs\.?)?\s*([\d,]{3,}))?$/i)
    ?? text.match(/deal\s+(?:banao|bana do|add karo)\s+(.+?)(?:\s+([\d,]+))?$/i);
  if (m && /(create|add|new|banao|bana)/i.test(low))
    return { type: 'create_deal', title: clean(m[1]), value: Number((m[2] ?? '0').replace(/,/g, '')) || 0 };

  m = text.match(/(?:create|new|banao|bana do)\s+(?:a\s+)?broadcast(?:\s+draft)?\s+(.+)$/i)
    ?? text.match(/broadcast\s+(?:draft\s+)?(?:banao|bana do)\s+(.+)$/i);
  if (m) return { type: 'create_broadcast_draft', name: clean(m[1]) };

  m = text.match(/(?:create|new|banao|bana do)\s+(?:an?\s+)?automation(?:\s+draft)?\s+(.+)$/i)
    ?? text.match(/automation\s+(?:draft\s+)?(?:banao|bana do)\s+(.+)$/i);
  if (m) return { type: 'create_automation_draft', name: clean(m[1]) };

  m = text.match(/assign\s+(?:this\s+)?(?:chat|conversation)?\s*(?:to|ko)\s+(.+)$/i)
    ?? text.match(/(.+?)\s+ko\s+assign\s+karo$/i);
  if (m && /assign/.test(low)) return { type: 'assign_conversation', assignee: clean(m[1]) };

  if (/^(resolve|close)\s+(this\s+)?(chat|conversation)|chat\s+(resolve|close|band)\s+karo|resolve\s+karo/.test(low))
    return { type: 'resolve_conversation' };

  m = text.match(/(?:search|find|dhoondo|dhundo|khojo)\s+(?:contact\s+)?(.+)$/i)
    ?? text.match(/contact\s+(?:search|dhoondo)\s+(.+)$/i);
  if (m && /(search|find|dhoondo|dhundo|khojo)/.test(low))
    return { type: 'search_contacts', query: clean(m[1]) };

  if (/^(open|go to|show|khol|kholo|le chalo|jao|dikhao)\b/.test(low) || /\b(kholo|khol do|dikhao)\b/.test(low)) {
    for (const [re, path, label] of PAGES)
      if (re.test(low)) return { type: 'navigate', path, label };
  }
  return null;
}

export function describeAction(a: HelpAction, lang: 'en' | 'hinglish'): string {
  const h = lang === 'hinglish';
  switch (a.type) {
    case 'navigate': return h ? `${a.label} khol raha hoon.` : `Opening ${a.label}.`;
    case 'search_contacts': return h ? `"${a.query}" search kar raha hoon…` : `Searching for "${a.query}"…`;
    case 'create_contact': return h ? `Contact banau: ${a.name}, ${a.phone}?` : `Create contact: ${a.name}, ${a.phone}?`;
    case 'create_deal': return h ? `Deal banau: ${a.title}${a.value ? `, ₹${a.value.toLocaleString('en-IN')}` : ''}? (pehle pipeline contact lagega)` : `Create deal: ${a.title}${a.value ? `, ₹${a.value.toLocaleString('en-IN')}` : ''}?`;
    case 'create_broadcast_draft': return h ? `Broadcast draft banau: "${a.name}"? Bhejunga nahi, sirf draft.` : `Create broadcast draft "${a.name}"? Draft only — nothing will be sent.`;
    case 'create_automation_draft': return h ? `Automation draft banau: "${a.name}"? Band (inactive) rahega.` : `Create automation draft "${a.name}"? It stays inactive.`;
    case 'assign_conversation': return h ? `Ye chat ${a.assignee} ko assign karu?` : `Assign this chat to ${a.assignee}?`;
    case 'resolve_conversation': return h ? 'Ye chat resolved mark karu?' : 'Mark this chat resolved?';
    case 'screen_status': return h ? 'Screen check kar raha hoon…' : 'Checking your screen…';
    case 'health_check': return h ? 'Poora system check kar raha hoon — har channel, funnel aur element…' : 'Running a full system check — every channel, funnel stage and element…';
    case 'fix_issue': return h ? 'Problem dhoondh kar fix bata raha hoon…' : 'Diagnosing the issue and the fix…';
    case 'create_ticket': return h ? 'Support ticket bana raha hoon…' : 'Creating a support ticket…';
    case 'send_message': return h ? `Ye message is chat mein bhejun? "${a.text}"` : `Send this message in this chat? "${a.text}"`;
    case 'delete_contact': return h ? `Contact "${a.query}" hamesha ke liye delete karu? Ye wapas nahi aayega.` : `Permanently delete contact "${a.query}"? This cannot be undone.`;
    case 'mark_notifications_read': return h ? 'Saari notifications read mark kar raha hoon…' : 'Marking all notifications read…';
  }
}
