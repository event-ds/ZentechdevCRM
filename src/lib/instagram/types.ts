/** Instagram channel types (Instagram Login, official API only).
 *
 * Rows mirror supabase/migrations/076_instagram_channel.sql. Nothing
 * here ever carries an access token — tokens stay encrypted in
 * ig_accounts and are only decrypted inside server.ts. */

/** Why the Instagram page is in setup/demo state, if it is. */
export type InstagramSetupIssue = "env" | "table" | null;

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
  direction: "inbound" | "outbound";
  body: string | null;
  messageType: string;
  createdAt: string;
}

export type KeywordMatchType = "exact" | "contains";

export interface IgCommentRule {
  id: string;
  name: string;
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
  "received" | "no_match" | "ignored" | "sent" | "failed" | "rate_limited";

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
    id: "demo-1",
    contactId: "demo-c1",
    igsid: "demo",
    username: "demo.weddingplanner",
    name: "Demo Wedding Planner",
    lastMessageAt: null,
    lastMessagePreview: "Hi! December ki date available hai? (Demo)",
    unreadCount: 1,
    windowExpiresAt: null,
  },
  {
    id: "demo-2",
    contactId: "demo-c2",
    igsid: "demo",
    username: "demo.clinic",
    name: "Demo Clinic",
    lastMessageAt: null,
    lastMessagePreview: "Packages bhejo please (Demo)",
    unreadCount: 0,
    windowExpiresAt: null,
  },
];

export const demoRules: IgCommentRule[] = [
  {
    id: "demo-rule-1",
    name: 'Comment "DATE" (Demo)',
    keyword: "DATE",
    matchType: "exact",
    mediaId: null,
    publicReplyText: "DM bhej diya hai, check karo! 💌",
    privateDmText:
      "Hi! Date check karne ke liye apni event date aur city batao — hum turant confirm karte hain. (Demo)",
    buttonTitle: "WhatsApp par baat karo",
    buttonUrl: "https://example.com/whatsapp",
    isActive: true,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  },
];
