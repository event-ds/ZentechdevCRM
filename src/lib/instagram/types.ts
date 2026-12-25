/** Instagram channel types (Instagram Login, official API only).
 *
 * Rows mirror supabase/migrations/076_instagram_channel.sql. Nothing
 * here ever carries an access token — tokens stay encrypted in
 * ig_accounts and are only decrypted inside server.ts. */

/** Why the Instagram page is in setup/demo state, if it is. */
export type InstagramSetupIssue = 'env' | 'table' | null;

export interface InstagramConnection {
  igUserId: string;
  username: string | null;
  accountType: string | null;
  profilePictureUrl: string | null;
  tokenExpiresAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface IgConversationSummary {
  id: string;
  contactId: string;
  igsid: string;
  username: string | null;
  name: string | null;
  profilePic: string | null;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  /** ISO time the 24-hour reply window closes; null = never opened. */
  windowExpiresAt: string | null;
}

export interface IgMessageRow {
  id: string;
  conversationId: string;
  mid: string | null;
  direction: 'inbound' | 'outbound';
  body: string | null;
  messageType: string;
  createdAt: string;
}

export type KeywordMatchType = 'exact' | 'contains' | 'any';

export interface IgCommentRule {
  id: string;
  name: string;
  /** One keyword, or several comma-separated ("DEMO, price, details");
   * any entry triggers. Matching is case-insensitive. Empty string
   * when matchType is 'any' (every comment triggers). */
  keyword: string;
  matchType: KeywordMatchType;
  /** null = all posts/reels. */
  mediaId: string | null;
  publicReplyText: string | null;
  privateDmText: string;
  buttonTitle: string | null;
  buttonUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type IgCommentEventStatus =
  'received' | 'no_match' | 'ignored' | 'sent' | 'failed' | 'rate_limited';

export interface IgCommentEvent {
  id: string;
  ruleId: string | null;
  commentId: string;
  mediaId: string | null;
  commenterUsername: string | null;
  commentText: string | null;
  status: IgCommentEventStatus;
  error: string | null;
  createdAt: string;
}

/** Validated rule input from the rules API / UI form. */
export interface IgCommentRuleInput {
  name: string;
  /** Canonical comma-joined keyword list; '' for matchType 'any'. */
  keyword: string;
  matchType: KeywordMatchType;
  mediaId: string | null;
  publicReplyText: string | null;
  privateDmText: string;
  buttonTitle: string | null;
  buttonUrl: string | null;
  isActive: boolean;
}

/** Clearly-labelled demo rows for the setup state (mirrors the Meta
 * Ads demo campaigns). Never presented as live data. */
export const demoConversations: IgConversationSummary[] = [
  {
    id: 'demo-1',
    contactId: 'demo-c1',
    igsid: 'demo',
    username: 'demo.weddingplanner',
    name: 'Demo Wedding Planner',
    profilePic: null,
    lastMessageAt: '2026-12-23T11:42:00+05:30',
    lastMessagePreview:
      'Budget 3–4 lakh ke around hai. December ki date available hai na? (Demo)',
    unreadCount: 1,
    windowExpiresAt: null,
  },
  {
    id: 'demo-2',
    contactId: 'demo-c2',
    igsid: 'demo',
    username: 'demo.clinic',
    name: 'Demo Clinic',
    profilePic: null,
    lastMessageAt: '2026-12-23T10:18:00+05:30',
    lastMessagePreview: 'Packages bhejo please, phir decide karte hain (Demo)',
    unreadCount: 0,
    windowExpiresAt: null,
  },
];

export const demoRules: IgCommentRule[] = [
  {
    id: 'demo-rule-1',
    name: 'Comment "DATE" (Demo)',
    keyword: 'DATE',
    matchType: 'exact',
    mediaId: null,
    publicReplyText: 'DM bhej diya hai, check karo! 💌',
    privateDmText:
      'Hi! Date check karne ke liye apni event date aur city batao — hum turant confirm karte hain. (Demo)',
    buttonTitle: 'WhatsApp par baat karo',
    buttonUrl: 'https://example.com/whatsapp',
    isActive: true,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  },
];

/** Demo DM threads keyed by demo conversation id, so the setup-state
 * inbox shows a realistic thread instead of an empty pane. Fixed ISO
 * times (no Date.now()) keep server/client renders identical. */
export const demoMessages: Record<string, IgMessageRow[]> = {
  'demo-1': [
    {
      id: 'demo-1-m1',
      conversationId: 'demo-1',
      mid: null,
      direction: 'inbound',
      body: 'Hi! December mein shaadi hai, Indore mein venue chahiye tha 🙏',
      messageType: 'text',
      createdAt: '2026-12-23T11:24:00+05:30',
    },
    {
      id: 'demo-1-m2',
      conversationId: 'demo-1',
      mid: null,
      direction: 'outbound',
      body: 'Namaste! Bilkul help karte hain 😊 Exact date aur approx guests bata dijiye?',
      messageType: 'text',
      createdAt: '2026-12-23T11:27:00+05:30',
    },
    {
      id: 'demo-1-m3',
      conversationId: 'demo-1',
      mid: null,
      direction: 'inbound',
      body: '18 December, around 400 guests. Decoration + catering dono chahiye',
      messageType: 'text',
      createdAt: '2026-12-23T11:31:00+05:30',
    },
    {
      id: 'demo-1-m4',
      conversationId: 'demo-1',
      mid: null,
      direction: 'outbound',
      body: 'Perfect! 18 Dec ke liye slot check karke packages bhej raha hu. Budget range bata denge to best options dunga 👍',
      messageType: 'text',
      createdAt: '2026-12-23T11:36:00+05:30',
    },
    {
      id: 'demo-1-m5',
      conversationId: 'demo-1',
      mid: null,
      direction: 'inbound',
      body: 'Budget 3–4 lakh ke around hai. December ki date available hai na? (Demo)',
      messageType: 'text',
      createdAt: '2026-12-23T11:42:00+05:30',
    },
  ],
  'demo-2': [
    {
      id: 'demo-2-m1',
      conversationId: 'demo-2',
      mid: null,
      direction: 'inbound',
      body: 'Hi, skin treatment ke packages jaanna tha',
      messageType: 'text',
      createdAt: '2026-12-23T10:02:00+05:30',
    },
    {
      id: 'demo-2-m2',
      conversationId: 'demo-2',
      mid: null,
      direction: 'outbound',
      body: 'Hello! Zaroor 😊 Kis concern ke liye treatment chahiye — acne, pigmentation ya glow?',
      messageType: 'text',
      createdAt: '2026-12-23T10:05:00+05:30',
    },
    {
      id: 'demo-2-m3',
      conversationId: 'demo-2',
      mid: null,
      direction: 'inbound',
      body: 'Acne marks ke liye. Sessions kitne lagenge?',
      messageType: 'text',
      createdAt: '2026-12-23T10:09:00+05:30',
    },
    {
      id: 'demo-2-m4',
      conversationId: 'demo-2',
      mid: null,
      direction: 'outbound',
      body: 'Usually 4–6 sessions mein achha result milta hai. Kal free consultation book kar du? Doctor skin dekh ke exact plan bata denge',
      messageType: 'text',
      createdAt: '2026-12-23T10:14:00+05:30',
    },
    {
      id: 'demo-2-m5',
      conversationId: 'demo-2',
      mid: null,
      direction: 'inbound',
      body: 'Packages bhejo please, phir decide karte hain (Demo)',
      messageType: 'text',
      createdAt: '2026-12-23T10:18:00+05:30',
    },
  ],
};
