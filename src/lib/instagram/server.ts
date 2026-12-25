import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHmac } from 'node:crypto';

import { checkRateLimit } from '@/lib/rate-limit';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import {
  IG_GRAPH_BASE,
  INSTAGRAM_SCOPES,
  buildPrivateReplyPayload,
  buildTextMessagePayload,
  cleanIgLabel,
  cleanMetaId,
  parseAppSecretCandidates,
  parseIgContactProfile,
  resolveInstagramConfigId,
  sanitizeGraphMessage,
  selectAssignedInstagramAccount,
  type AssignedInstagramAccount,
  isWindowOpen,
  windowExpiryFrom,
  type IgSendPayload,
} from './graph';
import { findMatchingRule } from './keyword';
import type {
  IgCommentEvent,
  IgCommentRule,
  IgCommentRuleInput,
  IgConversationSummary,
  IgMessageRow,
  InstagramConnection,
  InstagramSetupIssue,
} from './types';
import type { IgWebhookEvent } from './webhook';

/**
 * Server-only Instagram channel (Unified Login, official API).
 *
 * Env:
 *   META_APP_ID / META_APP_SECRET        — Meta app credentials
 *     (Unified Login never uses separate Instagram app credentials).
 *   META_INSTAGRAM_CONFIG_ID             — Facebook Login for
 *     Business configuration id; falls back to the ZenTechDev WA CRM
 *     configuration when unset (config_id is not a secret).
 *   INSTAGRAM_WEBHOOK_VERIFY_TOKEN       — operator-chosen string,
 *     pasted into the Meta webhook config; GET verification echoes
 *     the challenge only when it matches.
 *
 * Tokens are stored AES-256-GCM encrypted (ENCRYPTION_KEY keyring) in
 * ig_accounts (migration 076) and only decrypted here. Nothing in
 * this module returns a token/secret, and Graph errors collapse to
 * short codes so payloads (which can echo token fragments) never leak.
 *
 * Graceful degradation: every loader returns a setup issue
 * ("env" | "table") instead of throwing when configuration or the
 * migration is missing, mirroring src/lib/meta-ads/server.ts.
 */

export class InstagramError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function instagramCredentials(): {
  appId: string;
  appSecret: string;
  appIdCandidates: string[];
  appSecretCandidates: string[];
  configId: string;
} | null {
  const appIdCandidates = [
    ...new Set(
      [
        cleanMetaId(process.env.META_APP_ID),
        cleanMetaId(process.env.INSTAGRAM_APP_ID),
      ].filter((v): v is string => Boolean(v))
    ),
  ];
  // META_APP_SECRET may be a comma list, quoted, or previously held a
  // WhatsApp access token — only 32-hex entries are real secrets, and
  // every candidate is tried at exchange (first may be stale/wrong app).
  const appSecretCandidates = parseAppSecretCandidates(
    process.env.META_APP_SECRET,
    process.env.INSTAGRAM_APP_SECRET
  );
  if (!appIdCandidates.length || !appSecretCandidates.length) return null;
  return {
    appId: appIdCandidates[0],
    appSecret: appSecretCandidates[0],
    appIdCandidates,
    appSecretCandidates,
    configId: resolveInstagramConfigId(
      process.env.META_INSTAGRAM_CONFIG_ID ?? process.env.INSTAGRAM_CONFIG_ID
    ),
  };
}

export function instagramWebhookVerifyToken(): string | null {
  return process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim() || null;
}

export interface InstagramSetupStatus {
  appId: boolean;
  appSecret: boolean;
  configId: boolean;
  verifyToken: boolean;
}

/**
 * Presence-only env status for the setup checklist — never returns
 * values. appSecret is true only for a real 32-hex secret (a pasted
 * access token does not count). Table/migration status comes from
 * loadInstagramPageData's issue ("table" = migration 076 missing).
 */
export function instagramSetupStatus(): InstagramSetupStatus {
  return {
    appId: Boolean(
      cleanMetaId(process.env.META_APP_ID) ??
      cleanMetaId(process.env.INSTAGRAM_APP_ID)
    ),
    appSecret:
      parseAppSecretCandidates(
        process.env.META_APP_SECRET,
        process.env.INSTAGRAM_APP_SECRET
      ).length > 0,
    // Always resolvable: env override or the built-in WA CRM config.
    configId: true,
    verifyToken: instagramWebhookVerifyToken() !== null,
  };
}

function siteBase(origin: string): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || origin).replace(
    /\/$/,
    ''
  );
}

export function instagramRedirectUri(origin: string): string {
  return `${siteBase(origin)}/api/instagram/callback`;
}

export function instagramWebhookUrl(origin: string): string {
  return `${siteBase(origin)}/api/instagram/webhook`;
}

let _admin: SupabaseClient | null = null;
function admin(): SupabaseClient {
  _admin ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  return _admin;
}

const IG_TABLES =
  /ig_accounts|ig_contacts|ig_conversations|ig_messages|ig_comment_rules|ig_comment_events/;

function isMissingTable(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (IG_TABLES.test(error.message ?? '') &&
      /(does not exist|schema cache|not find)/i.test(error.message ?? ''))
  );
}

function isUniqueViolation(
  error: { code?: string; message?: string } | null
): boolean {
  return error?.code === '23505';
}

// ---------------------------------------------------------------
// Row shapes (service-role reads; token column only where needed)
// ---------------------------------------------------------------

interface IgAccountRow {
  id: string;
  account_id: string;
  ig_user_id: string;
  username: string | null;
  account_type: string | null;
  profile_picture_url: string | null;
  encrypted_access_token: string;
  token_expires_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
}

const CONNECTION_COLUMNS =
  'ig_user_id, username, account_type, profile_picture_url, token_expires_at, last_synced_at, last_error';

function toConnection(
  row: Omit<IgAccountRow, 'id' | 'account_id' | 'encrypted_access_token'>
): InstagramConnection {
  return {
    igUserId: row.ig_user_id,
    username: row.username,
    accountType: row.account_type,
    profilePictureUrl: row.profile_picture_url,
    tokenExpiresAt: row.token_expires_at,
    lastSyncedAt: row.last_synced_at,
    lastError: row.last_error,
  };
}

interface RuleRow {
  id: string;
  name: string;
  keyword: string;
  match_type: 'exact' | 'contains' | 'any';
  media_id: string | null;
  public_reply_text: string | null;
  private_dm_text: string;
  button_title: string | null;
  button_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const RULE_COLUMNS =
  'id, name, keyword, match_type, media_id, public_reply_text, private_dm_text, button_title, button_url, is_active, created_at, updated_at';

function toRule(row: RuleRow): IgCommentRule {
  return {
    id: row.id,
    name: row.name,
    keyword: row.keyword,
    matchType: row.match_type,
    mediaId: row.media_id,
    publicReplyText: row.public_reply_text,
    privateDmText: row.private_dm_text,
    buttonTitle: row.button_title,
    buttonUrl: row.button_url,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---------------------------------------------------------------
// Loaders for the /instagram page
// ---------------------------------------------------------------

export interface InstagramPageData {
  connection: InstagramConnection | null;
  issue: InstagramSetupIssue;
  conversations: IgConversationSummary[];
  rules: IgCommentRule[];
  events: IgCommentEvent[];
}

export type InstagramPageTab = 'inbox' | 'rules' | 'log';

// Page-size caps: the inbox renders the whole list/thread client-side,
// so fetch only what a phone screen can plausibly scroll through.
const CONVERSATION_LIMIT = 50;
const RULE_LIMIT = 200;
const EVENT_LIMIT = 50;

// Contact fields ride along via the ig_contact_id FK embed instead of
// a second sequential ig_contacts round-trip after the list loads.
// Single literal: Supabase's select-string type parser rejects
// concatenated column lists.
const CONVERSATION_COLUMNS =
  'id, last_message_at, last_message_preview, unread_count, ig_contacts(id, igsid, username, name, profile_pic, window_expires_at)';

interface ConversationJoinedRow {
  id: string;
  last_message_at: string | null;
  last_message_preview: string | null;
  unread_count: number;
  ig_contacts:
    | {
        id: string;
        igsid: string;
        username: string | null;
        name: string | null;
        profile_pic: string | null;
        window_expires_at: string | null;
      }
    | {
        id: string;
        igsid: string;
        username: string | null;
        name: string | null;
        profile_pic: string | null;
        window_expires_at: string | null;
      }[]
    | null;
}

function toConversationSummary(
  row: ConversationJoinedRow
): IgConversationSummary | null {
  const contact = Array.isArray(row.ig_contacts)
    ? row.ig_contacts[0]
    : row.ig_contacts;
  if (!contact) return null;
  return {
    id: row.id,
    contactId: contact.id,
    igsid: contact.igsid,
    // Numeric-only values are leaked IGSIDs, not names.
    username: cleanIgLabel(contact.username),
    name: cleanIgLabel(contact.name),
    profilePic: contact.profile_pic ?? null,
    lastMessageAt: row.last_message_at,
    lastMessagePreview: row.last_message_preview,
    unreadCount: row.unread_count,
    windowExpiresAt: contact.window_expires_at,
  };
}

/**
 * Page data, scoped to the visible tab: the connection row always
 * loads (header badge + setup checklist), but conversations, rules
 * and log events only load for their own tab. Omitting `tab` keeps
 * the old load-everything behaviour for API callers that pick the
 * fields they need. All queries run in one parallel round-trip;
 * the only possible follow-up is fetching a selected conversation
 * that fell outside the newest CONVERSATION_LIMIT.
 */
export async function loadInstagramPageData(
  accountId: string,
  options?: {
    tab?: InstagramPageTab;
    selectedConversationId?: string | null;
  }
): Promise<InstagramPageData> {
  const empty: InstagramPageData = {
    connection: null,
    issue: instagramCredentials() ? null : 'env',
    conversations: [],
    rules: [],
    events: [],
  };
  const tab = options?.tab;
  const db = admin();
  const [connRes, convRes, rulesRes, eventsRes] = await Promise.all([
    db
      .from('ig_accounts')
      .select(CONNECTION_COLUMNS)
      .eq('account_id', accountId)
      .maybeSingle(),
    !tab || tab === 'inbox'
      ? db
          .from('ig_conversations')
          .select(CONVERSATION_COLUMNS)
          .eq('account_id', accountId)
          .order('last_message_at', { ascending: false, nullsFirst: false })
          .limit(CONVERSATION_LIMIT)
      : null,
    !tab || tab === 'rules'
      ? db
          .from('ig_comment_rules')
          .select(RULE_COLUMNS)
          .eq('account_id', accountId)
          .order('created_at', { ascending: true })
          .limit(RULE_LIMIT)
      : null,
    !tab || tab === 'log'
      ? db
          .from('ig_comment_events')
          .select(
            'id, rule_id, comment_id, media_id, commenter_username, comment_text, status, error, created_at'
          )
          .eq('account_id', accountId)
          .order('created_at', { ascending: false })
          .limit(EVENT_LIMIT)
      : null,
  ]);

  // Partial failure must not nuke the whole page: one failing query
  // (e.g. events) previously hid a live connection behind demo data.
  const errors = [
    connRes.error,
    convRes?.error,
    rulesRes?.error,
    eventsRes?.error,
  ].filter(Boolean);
  if (errors.some((e) => isMissingTable(e ?? null))) {
    return { ...empty, issue: 'table' };
  }
  for (const e of errors) {
    console.error(
      '[instagram] page load partial failure:',
      e?.code ?? 'unknown'
    );
  }

  const conversations = ((convRes?.data ?? []) as ConversationJoinedRow[])
    .map(toConversationSummary)
    .filter((c): c is IgConversationSummary => c !== null);

  // A deep-linked (?c=) thread older than the list cap must still
  // open instead of silently falling back to the newest thread.
  const selectedId = options?.selectedConversationId;
  if (selectedId && !conversations.some((c) => c.id === selectedId)) {
    const { data } = await db
      .from('ig_conversations')
      .select(CONVERSATION_COLUMNS)
      .eq('account_id', accountId)
      .eq('id', selectedId)
      .maybeSingle();
    const selected = data
      ? toConversationSummary(data as ConversationJoinedRow)
      : null;
    // Older than every listed thread, so appending keeps recency order.
    if (selected) conversations.push(selected);
  }

  // Contacts created from DM webhooks have no username (the webhook
  // only carries the numeric IGSID) — resolve + persist real
  // usernames/names/photos so the inbox never shows random numbers.
  if (conversations.some((c) => !c.username && !c.name)) {
    await resolveMissingContactProfiles(accountId, conversations).catch(
      () => undefined
    );
  }

  return {
    connection: connRes.data
      ? toConnection(
          connRes.data as Omit<
            IgAccountRow,
            'id' | 'account_id' | 'encrypted_access_token'
          >
        )
      : null,
    issue: instagramCredentials() ? null : 'env',
    conversations,
    rules: ((rulesRes?.data ?? []) as RuleRow[]).map(toRule),
    events: (
      (eventsRes?.data ?? []) as {
        id: string;
        rule_id: string | null;
        comment_id: string;
        media_id: string | null;
        commenter_username: string | null;
        comment_text: string | null;
        status: IgCommentEvent['status'];
        error: string | null;
        created_at: string;
      }[]
    ).map((e) => ({
      id: e.id,
      ruleId: e.rule_id,
      commentId: e.comment_id,
      mediaId: e.media_id,
      commenterUsername: e.commenter_username,
      commentText: e.comment_text,
      status: e.status,
      error: e.error,
      createdAt: e.created_at,
    })),
  };
}

export async function loadMessages(
  accountId: string,
  conversationId: string
): Promise<IgMessageRow[]> {
  const { data, error } = await admin()
    .from('ig_messages')
    .select(
      'id, conversation_id, mid, direction, body, message_type, created_at'
    )
    .eq('account_id', accountId)
    .eq('conversation_id', conversationId)
    // Newest 100, reversed below — ascending+limit would freeze
    // long threads at their first 100 messages forever.
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    if (!isMissingTable(error)) {
      console.error(
        '[instagram] messages load failed:',
        error.code ?? 'unknown'
      );
    }
    return [];
  }
  return (
    (data ?? []) as {
      id: string;
      conversation_id: string;
      mid: string | null;
      direction: 'inbound' | 'outbound';
      body: string | null;
      message_type: string;
      created_at: string;
    }[]
  )
    .map((m) => ({
      id: m.id,
      conversationId: m.conversation_id,
      mid: m.mid,
      direction: m.direction,
      body: m.body,
      messageType: m.message_type,
      createdAt: m.created_at,
    }))
    .reverse();
}

export async function markConversationRead(
  accountId: string,
  conversationId: string
): Promise<void> {
  const { error } = await admin()
    .from('ig_conversations')
    .update({ unread_count: 0 })
    .eq('account_id', accountId)
    .eq('id', conversationId)
    .gt('unread_count', 0);
  if (error && !isMissingTable(error)) {
    console.error('[instagram] mark read failed:', error.code ?? 'unknown');
  }
}

// ---------------------------------------------------------------
// Graph calls (Unified Login: graph.facebook.com). Errors -> short codes only.
// ---------------------------------------------------------------

interface GraphErrorBody {
  error?: {
    code?: number;
    error_subcode?: number;
    type?: string;
    message?: string;
  };
  error_type?: string;
  code?: number;
}

function graphErrorCode(status: number, body: GraphErrorBody | null): string {
  const code = body?.error?.code ?? body?.code;
  if (code === 190) return 'token_expired';
  const sub = body?.error?.error_subcode;
  const msg = sanitizeGraphMessage(body?.error?.message);
  return `graph_${code ?? status}${sub ? `_${sub}` : ''}${msg ? `_${msg}` : ''}`;
}

function appSecretProof(token: string): string | null {
  const creds = instagramCredentials();
  if (!creds) return null;
  return createHmac('sha256', lastWorkingSecret ?? creds.appSecret)
    .update(token)
    .digest('hex');
}

type GraphAuthMode = 'bearer-proof' | 'param' | 'bearer';

async function graphGet(
  path: string,
  params: Record<string, string>,
  token?: string,
  authMode: GraphAuthMode = 'bearer-proof'
): Promise<Record<string, unknown>> {
  const url = new URL(`${IG_GRAPH_BASE}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  if (token && authMode === 'param') {
    // Meta's Unified Login guide passes access_token as a query
    // param; some system-user edges reject Bearer+proof with
    // graph error 1. Server-side only, never logged.
    url.searchParams.set('access_token', token);
  } else if (token && authMode === 'bearer-proof') {
    const proof = appSecretProof(token);
    if (proof) url.searchParams.set('appsecret_proof', proof);
  }
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
    headers:
      token && authMode !== 'param'
        ? { Authorization: `Bearer ${token}` }
        : undefined,
  });
  const body = (await res.json().catch(() => null)) as
    (Record<string, unknown> & GraphErrorBody) | null;
  if (!res.ok || !body || body.error) {
    throw new InstagramError(graphErrorCode(res.status, body));
  }
  return body;
}

async function graphPostJson(
  path: string,
  token: string,
  payload: IgSendPayload
): Promise<Record<string, unknown>> {
  const url = new URL(`${IG_GRAPH_BASE}/${path}`);
  const proof = appSecretProof(token);
  if (proof) url.searchParams.set('appsecret_proof', proof);
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => null)) as
    (Record<string, unknown> & GraphErrorBody) | null;
  if (!res.ok || !body || body.error) {
    throw new InstagramError(graphErrorCode(res.status, body));
  }
  return body;
}

async function graphPostForm(
  path: string,
  token: string,
  fields: Record<string, string>
): Promise<Record<string, unknown>> {
  const url = new URL(`${IG_GRAPH_BASE}/${path}`);
  const proof = appSecretProof(token);
  if (proof) url.searchParams.set('appsecret_proof', proof);
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Bearer ${token}`,
    },
    body: new URLSearchParams(fields),
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => null)) as
    (Record<string, unknown> & GraphErrorBody) | null;
  if (!res.ok || !body || body.error) {
    throw new InstagramError(graphErrorCode(res.status, body));
  }
  return body;
}

/**
 * Authorization code -> Business Integration System User token.
 * Unified Login exchanges on graph.facebook.com with the Meta app
 * id/secret (never Instagram app credentials); there is no second
 * ig_exchange_token hop and no OAuth refresh grant. Lifetime comes
 * from the dashboard configuration (expires_in may be absent for a
 * non-expiring configuration).
 */
let lastWorkingSecret: string | null = null;

export async function exchangeCodeForLongLivedToken(
  code: string,
  redirectUri: string
): Promise<{ token: string; expiresAt: string | null }> {
  const creds = instagramCredentials();
  if (!creds) throw new InstagramError('env_missing');
  const cleanCode = code.replace(/#_$/, '').trim();

  // Exhaust exchange shapes sequentially. Failed validation does not
  // consume the code; a success returns immediately. Variants cover
  // redirect_uri present/absent, GET vs POST, grant_type, config_id,
  // and every app-id/secret candidate parsed from env.
  type Attempt = { label: string; run: () => Promise<Record<string, unknown>> };
  const attempts: Attempt[] = [];
  for (const appId of creds.appIdCandidates) {
    for (const secret of creds.appSecretCandidates) {
      const base = { client_id: appId, client_secret: secret, code: cleanCode };
      const post = (fields: Record<string, string>) => async () => {
        const res = await fetch(`${IG_GRAPH_BASE}/oauth/access_token`, {
          signal: AbortSignal.timeout(10_000),
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(fields),
          cache: 'no-store',
        });
        const body = (await res.json().catch(() => null)) as
          (Record<string, unknown> & GraphErrorBody) | null;
        if (!res.ok || !body || body.error) {
          throw new InstagramError(graphErrorCode(res.status, body));
        }
        return body;
      };
      attempts.push(
        {
          label: 'get_redirect',
          run: () =>
            graphGet('oauth/access_token', {
              ...base,
              redirect_uri: redirectUri,
            }),
        },
        {
          label: 'get_redirect_config',
          run: () =>
            graphGet('oauth/access_token', {
              ...base,
              redirect_uri: redirectUri,
              config_id: creds.configId,
            }),
        },
        {
          label: 'post_redirect_grant',
          run: post({
            ...base,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
          }),
        },
        {
          label: 'post_grant',
          run: post({ ...base, grant_type: 'authorization_code' }),
        },
        { label: 'get_plain', run: () => graphGet('oauth/access_token', base) }
      );
      // Tag secret for proof reuse via closure index below.
      attempts
        .slice(-5)
        .forEach((a) => ((a as Attempt & { secret?: string }).secret = secret));
    }
  }

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const body = await attempt.run();
      const token =
        typeof body.access_token === 'string' && body.access_token
          ? body.access_token
          : null;
      if (!token) throw new InstagramError('no_token');
      lastWorkingSecret =
        (attempt as Attempt & { secret?: string }).secret ?? null;
      const expiresIn =
        typeof body.expires_in === 'number' && body.expires_in > 0
          ? body.expires_in
          : null;
      return {
        token,
        expiresAt: expiresIn
          ? new Date(Date.now() + expiresIn * 1000).toISOString()
          : null,
      };
    } catch (err) {
      const codeName = err instanceof InstagramError ? err.code : 'unknown';
      errors.push(`${attempt.label}:${codeName}`);
      // Code itself invalid/expired: further shapes cannot help.
      if (
        /invalid.*code|code.*expired|authorization_code/.test(codeName) &&
        !codeName.includes('grant')
      )
        break;
    }
  }
  console.error(
    '[instagram] token exchange attempts failed:',
    errors.join(' | ')
  );
  // A code-used error anywhere means a duplicate callback already
  // exchanged this code; surface it specifically so the callback can
  // resolve to the just-saved connection instead of a failure banner.
  if (errors.some((e) => /36009|authorization_code_has_been_used/.test(e))) {
    throw new InstagramError('token_code_used');
  }
  const first = errors[0]?.split(':').slice(1).join(':') ?? 'unknown';
  throw new InstagramError(`token_${first}`.slice(0, 120));
}

export interface InstagramProfile {
  igUserId: string;
  username: string | null;
  accountType: string | null;
  profilePictureUrl: string | null;
}

/**
 * Under Unified Login /me is the system user, not the Instagram
 * account: discover shared accounts via assigned_instagram_accounts,
 * select one (see selectAssignedInstagramAccount), then read its
 * profile by id.
 */
export async function fetchInstagramProfile(
  token: string,
  preferredIgUserId: string | null
): Promise<InstagramProfile> {
  const accounts: AssignedInstagramAccount[] = [];
  const seen = new Set<string>();
  const add = (id: unknown, username: unknown) => {
    if (id == null || seen.has(String(id))) return;
    seen.add(String(id));
    accounts.push({
      id: String(id),
      username: typeof username === 'string' ? username : null,
    });
  };
  const errors: string[] = [];
  const modes: GraphAuthMode[] = ['param', 'bearer', 'bearer-proof'];

  // 1) Documented edge. A graph_1 here must not abort discovery:
  // try each auth variant, then fall through to other sources.
  for (const mode of modes) {
    if (accounts.length) break;
    try {
      let after: string | undefined;
      for (let page = 0; page < 20; page++) {
        const body = await graphGet(
          'me/assigned_instagram_accounts',
          { fields: 'id,username', ...(after ? { after } : {}) },
          token,
          mode
        );
        const data = Array.isArray(body.data) ? body.data : [];
        for (const e of data as Record<string, unknown>[])
          add(e.id, e.username);
        const paging = body.paging as
          { cursors?: { after?: string } } | undefined;
        const next = paging?.cursors?.after;
        if (!data.length || !next || next === after) break;
        after = next;
      }
    } catch (err) {
      errors.push(err instanceof InstagramError ? err.code : 'unknown');
    }
  }

  // 2) Business edge via client_business_id.
  if (!accounts.length) {
    for (const mode of modes) {
      if (accounts.length) break;
      try {
        const me = await graphGet(
          'me',
          { fields: 'client_business_id' },
          token,
          mode
        );
        if (me.client_business_id == null) continue;
        const body = await graphGet(
          `${encodeURIComponent(String(me.client_business_id))}/instagram_accounts`,
          { fields: 'id,username' },
          token,
          mode
        );
        for (const e of (Array.isArray(body.data) ? body.data : []) as Record<
          string,
          unknown
        >[])
          add(e.id, e.username);
      } catch (err) {
        errors.push(err instanceof InstagramError ? err.code : 'unknown');
      }
    }
  }

  // 3) Page edge.
  if (!accounts.length) {
    for (const mode of modes) {
      if (accounts.length) break;
      try {
        const body = await graphGet(
          'me/accounts',
          { fields: 'instagram_business_account{id,username}' },
          token,
          mode
        );
        for (const e of (Array.isArray(body.data) ? body.data : []) as Record<
          string,
          unknown
        >[]) {
          const ig = e.instagram_business_account as
            Record<string, unknown> | undefined;
          if (ig) add(ig.id, ig.username);
        }
      } catch (err) {
        errors.push(err instanceof InstagramError ? err.code : 'unknown');
      }
    }
  }

  if (!accounts.length) {
    console.error('[instagram] discovery failed:', errors.join(','));
    throw new InstagramError(
      errors.length ? `discovery_${errors[0]}` : 'no_ig_account_shared'
    );
  }
  const selected = selectAssignedInstagramAccount(accounts, preferredIgUserId);
  if (!selected) throw new InstagramError('multiple_ig_accounts');

  const profile = await graphGet(
    encodeURIComponent(selected.id),
    { fields: 'id,username,profile_picture_url' },
    token,
    'param'
  ).catch(() => ({}) as Record<string, unknown>);
  return {
    igUserId: selected.id,
    username:
      typeof profile.username === 'string'
        ? profile.username
        : selected.username,
    accountType: null,
    profilePictureUrl:
      typeof profile.profile_picture_url === 'string'
        ? profile.profile_picture_url
        : null,
  };
}

/**
 * Subscribe this Instagram account to the app's webhooks. Verifying
 * the callback in App Dashboard is not enough under Unified Login:
 * each shared account needs its own subscribed_apps call with the
 * system-user token, or messages/comments never arrive.
 */
export async function subscribeInstagramAccount(
  token: string,
  igUserId: string
): Promise<void> {
  const body = await graphPostForm(
    `${encodeURIComponent(igUserId)}/subscribed_apps`,
    token,
    { subscribed_fields: 'messages,comments' }
  );
  if (body.success !== true) throw new InstagramError('subscribe_failed');
}

export async function saveConnection(opts: {
  accountId: string;
  userId: string;
  profile: InstagramProfile;
  token: string;
  expiresAt: string | null;
  lastError?: string | null;
}): Promise<{ issue: InstagramSetupIssue }> {
  const { error } = await admin()
    .from('ig_accounts')
    .upsert(
      {
        account_id: opts.accountId,
        connected_by: opts.userId,
        ig_user_id: opts.profile.igUserId,
        username: opts.profile.username,
        account_type: opts.profile.accountType,
        profile_picture_url: opts.profile.profilePictureUrl,
        encrypted_access_token: encrypt(opts.token),
        token_expires_at: opts.expiresAt,
        scopes: INSTAGRAM_SCOPES.join(','),
        last_error: opts.lastError ?? null,
        last_synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id' }
    );
  if (error) {
    if (isMissingTable(error)) return { issue: 'table' };
    if (isUniqueViolation(error)) {
      // Same Instagram account already wired to another CRM account.
      throw new InstagramError('ig_already_connected');
    }
    console.error(
      '[instagram] connection save failed:',
      error.code ?? 'unknown'
    );
    throw new InstagramError('save_failed');
  }
  return { issue: null };
}

export async function deleteConnection(accountId: string): Promise<void> {
  // Rules survive (ig_account_id SET NULL); contacts/conversations/
  // messages cascade with the ig_accounts row.
  await admin().from('ig_accounts').delete().eq('account_id', accountId);
}

// ---------------------------------------------------------------
// Contact profile resolution (username / name / photo)
// ---------------------------------------------------------------

/** Failed lookups are not retried for 10 minutes (per instance), so
 * the 30s inbox auto-refresh cannot hammer Graph for a contact
 * whose profile Meta will not return. */
const profileLookupMisses = new Map<string, number>();

async function fetchContactProfile(
  row: IgAccountRow,
  igsid: string
): Promise<ReturnType<typeof parseIgContactProfile> | null> {
  const missKey = `${row.id}:${igsid}`;
  const missedAt = profileLookupMisses.get(missKey);
  if (missedAt && Date.now() - missedAt < 10 * 60 * 1000) return null;
  try {
    const token = await usableToken(row);
    let body: Record<string, unknown>;
    try {
      body = await graphGet(
        encodeURIComponent(igsid),
        { fields: 'name,username,profile_pic' },
        token,
        'param'
      );
    } catch {
      body = await graphGet(
        encodeURIComponent(igsid),
        { fields: 'name,username,profile_pic' },
        token,
        'bearer-proof'
      );
    }
    const profile = parseIgContactProfile(body);
    if (!profile.username && !profile.name) {
      profileLookupMisses.set(missKey, Date.now());
      return null;
    }
    profileLookupMisses.delete(missKey);
    return profile;
  } catch {
    profileLookupMisses.set(missKey, Date.now());
    return null;
  }
}

async function persistContactProfile(
  contactId: string,
  profile: ReturnType<typeof parseIgContactProfile>
): Promise<void> {
  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (profile.username) patch.username = profile.username;
  if (profile.name) patch.name = profile.name;
  if (profile.profilePic) patch.profile_pic = profile.profilePic;
  await admin().from('ig_contacts').update(patch).eq('id', contactId);
}

/** Backfill usernames for existing conversations (bounded, parallel,
 * fail-soft: unresolved rows keep the neutral "Instagram user"). */
async function resolveMissingContactProfiles(
  accountId: string,
  conversations: IgConversationSummary[]
): Promise<void> {
  const missing = conversations
    .filter((c) => !c.username && !c.name)
    .slice(0, 20);
  if (!missing.length) return;
  const row = await loadAccountRow(accountId);
  if (!row) return;
  await Promise.all(
    missing.map(async (conv) => {
      const profile = await fetchContactProfile(row, conv.igsid);
      if (!profile) return;
      conv.username = profile.username;
      conv.name = profile.name;
      conv.profilePic = profile.profilePic ?? conv.profilePic;
      await persistContactProfile(conv.contactId, profile).catch(
        () => undefined
      );
    })
  );
}

async function loadAccountRow(accountId: string): Promise<IgAccountRow | null> {
  const { data, error } = await admin()
    .from('ig_accounts')
    .select(
      'id, account_id, ig_user_id, username, account_type, profile_picture_url, encrypted_access_token, token_expires_at, last_synced_at, last_error'
    )
    .eq('account_id', accountId)
    .maybeSingle();
  if (error || !data) return null;
  return data as IgAccountRow;
}

/**
 * Unified Login system-user tokens have no ig_refresh_token refresh;
 * lifetime is set by the dashboard configuration. An invalid token
 * surfaces as token_expired on send and needs a reconnect.
 */
async function usableToken(row: IgAccountRow): Promise<string> {
  return decrypt(row.encrypted_access_token);
}

async function sendPayload(
  row: IgAccountRow,
  payload: IgSendPayload
): Promise<string | null> {
  const token = await usableToken(row);
  try {
    const body = await graphPostJson(
      `${encodeURIComponent(row.ig_user_id)}/messages`,
      token,
      payload
    );
    await admin()
      .from('ig_accounts')
      .update({ last_error: null, last_synced_at: new Date().toISOString() })
      .eq('id', row.id);
    return typeof body.message_id === 'string' ? body.message_id : null;
  } catch (err) {
    const code = err instanceof InstagramError ? err.code : 'send_failed';
    await admin()
      .from('ig_accounts')
      .update({ last_error: code, updated_at: new Date().toISOString() })
      .eq('id', row.id);
    throw err instanceof InstagramError ? err : new InstagramError(code);
  }
}

// ---------------------------------------------------------------
// Contacts / conversations / messages
// ---------------------------------------------------------------

interface ContactRow {
  id: string;
  igsid: string;
  username: string | null;
  name?: string | null;
  profile_pic?: string | null;
  window_expires_at: string | null;
}

async function upsertContact(
  row: IgAccountRow,
  igsid: string,
  opts: {
    username?: string | null;
    name?: string | null;
    profilePic?: string | null;
    inboundAt?: Date;
  } = {}
): Promise<ContactRow> {
  const patch: Record<string, unknown> = {
    account_id: row.account_id,
    ig_account_id: row.id,
    igsid,
    updated_at: new Date().toISOString(),
  };
  if (cleanIgLabel(opts.username)) patch.username = cleanIgLabel(opts.username);
  if (cleanIgLabel(opts.name)) patch.name = cleanIgLabel(opts.name);
  if (opts.profilePic) patch.profile_pic = opts.profilePic;
  if (opts.inboundAt) {
    // Only ever extend the 24h window: a redelivered/out-of-order
    // old DM must not rewind a currently-open window.
    const { data: existing } = await admin()
      .from('ig_contacts')
      .select('window_expires_at')
      .eq('ig_account_id', row.id)
      .eq('igsid', igsid)
      .maybeSingle();
    const newExpiry = windowExpiryFrom(opts.inboundAt);
    const oldExpiry = existing?.window_expires_at as string | undefined;
    if (!oldExpiry || Date.parse(newExpiry) > Date.parse(oldExpiry)) {
      patch.last_inbound_at = opts.inboundAt.toISOString();
      patch.window_expires_at = newExpiry;
    }
  }
  const { data, error } = await admin()
    .from('ig_contacts')
    .upsert(patch, { onConflict: 'ig_account_id,igsid' })
    .select('id, igsid, username, name, profile_pic, window_expires_at')
    .single();
  if (error || !data) throw new InstagramError('contact_save_failed');
  return data as ContactRow;
}

interface ConversationRow {
  id: string;
  unread_count: number;
}

async function upsertConversation(
  row: IgAccountRow,
  contactId: string
): Promise<ConversationRow> {
  const { data, error } = await admin()
    .from('ig_conversations')
    .upsert(
      {
        account_id: row.account_id,
        ig_account_id: row.id,
        ig_contact_id: contactId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'ig_contact_id' }
    )
    .select('id, unread_count')
    .single();
  if (error || !data) throw new InstagramError('conversation_save_failed');
  return data as ConversationRow;
}

async function recordMessage(opts: {
  row: IgAccountRow;
  conversationId: string;
  contactId: string;
  mid: string | null;
  direction: 'inbound' | 'outbound';
  senderId: string | null;
  recipientId: string | null;
  body: string | null;
  messageType?: string;
}): Promise<'inserted' | 'duplicate'> {
  const { error } = await admin()
    .from('ig_messages')
    .insert({
      account_id: opts.row.account_id,
      ig_account_id: opts.row.id,
      conversation_id: opts.conversationId,
      contact_id: opts.contactId,
      mid: opts.mid,
      direction: opts.direction,
      sender_id: opts.senderId,
      recipient_id: opts.recipientId,
      body: opts.body,
      message_type: opts.messageType ?? 'text',
    });
  if (error) {
    if (isUniqueViolation(error)) return 'duplicate';
    throw new InstagramError('message_save_failed');
  }
  return 'inserted';
}

async function touchConversation(
  conversationId: string,
  preview: string | null,
  unreadCount?: number
): Promise<void> {
  const patch: Record<string, unknown> = {
    last_message_at: new Date().toISOString(),
    last_message_preview: preview?.slice(0, 200) ?? null,
    updated_at: new Date().toISOString(),
  };
  if (unreadCount !== undefined) patch.unread_count = unreadCount;
  await admin().from('ig_conversations').update(patch).eq('id', conversationId);
}

/**
 * Human reply from the CRM thread. Enforces the 24-hour window
 * before calling Meta (outside it Meta rejects anyway; failing here
 * gives the UI a clear window_closed code instead of a Graph error).
 */
export async function replyToConversation(opts: {
  accountId: string;
  conversationId: string;
  text: string;
}): Promise<{ mid: string | null }> {
  const row = await loadAccountRow(opts.accountId);
  if (!row) throw new InstagramError('not_connected');

  const { data: conv } = await admin()
    .from('ig_conversations')
    .select('id, ig_contact_id')
    .eq('account_id', opts.accountId)
    .eq('id', opts.conversationId)
    .maybeSingle();
  if (!conv) throw new InstagramError('conversation_not_found');
  const { data: contact } = await admin()
    .from('ig_contacts')
    .select('id, igsid, username, name, profile_pic, window_expires_at')
    .eq('id', (conv as { ig_contact_id: string }).ig_contact_id)
    .maybeSingle();
  if (!contact) throw new InstagramError('conversation_not_found');
  const contactRow = contact as ContactRow;
  if (!isWindowOpen(contactRow.window_expires_at)) {
    throw new InstagramError('window_closed');
  }

  const mid = await sendPayload(
    row,
    buildTextMessagePayload(contactRow.igsid, opts.text)
  );
  await recordMessage({
    row,
    conversationId: opts.conversationId,
    contactId: contactRow.id,
    mid,
    direction: 'outbound',
    senderId: row.ig_user_id,
    recipientId: contactRow.igsid,
    body: opts.text,
  });
  await touchConversation(opts.conversationId, opts.text, 0);
  return { mid };
}

// ---------------------------------------------------------------
// Comment-to-DM rules CRUD (admin-gated at the API layer)
// ---------------------------------------------------------------

function ruleColumns(input: IgCommentRuleInput): Record<string, unknown> {
  return {
    name: input.name,
    keyword: input.keyword,
    match_type: input.matchType,
    media_id: input.mediaId,
    public_reply_text: input.publicReplyText,
    private_dm_text: input.privateDmText,
    button_title: input.buttonTitle,
    button_url: input.buttonUrl,
    is_active: input.isActive,
    updated_at: new Date().toISOString(),
  };
}

export async function createRule(opts: {
  accountId: string;
  userId: string;
  input: IgCommentRuleInput;
}): Promise<{ rule: IgCommentRule | null; issue: InstagramSetupIssue }> {
  const accountRow = await loadAccountRow(opts.accountId);
  const { data, error } = await admin()
    .from('ig_comment_rules')
    .insert({
      account_id: opts.accountId,
      ig_account_id: accountRow?.id ?? null,
      created_by: opts.userId,
      ...ruleColumns(opts.input),
    })
    .select(RULE_COLUMNS)
    .single();
  if (error || !data) {
    if (isMissingTable(error)) return { rule: null, issue: 'table' };
    throw new InstagramError('rule_save_failed');
  }
  return { rule: toRule(data as RuleRow), issue: null };
}

export async function updateRule(opts: {
  accountId: string;
  ruleId: string;
  input: IgCommentRuleInput;
}): Promise<{ rule: IgCommentRule | null; issue: InstagramSetupIssue }> {
  const { data, error } = await admin()
    .from('ig_comment_rules')
    .update(ruleColumns(opts.input))
    .eq('account_id', opts.accountId)
    .eq('id', opts.ruleId)
    .select(RULE_COLUMNS)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return { rule: null, issue: 'table' };
    throw new InstagramError('rule_save_failed');
  }
  return { rule: data ? toRule(data as RuleRow) : null, issue: null };
}

export async function deleteRule(opts: {
  accountId: string;
  ruleId: string;
}): Promise<{ deleted: boolean; issue: InstagramSetupIssue }> {
  const { data, error } = await admin()
    .from('ig_comment_rules')
    .delete()
    .eq('account_id', opts.accountId)
    .eq('id', opts.ruleId)
    .select('id');
  if (error) {
    if (isMissingTable(error)) return { deleted: false, issue: 'table' };
    throw new InstagramError('rule_delete_failed');
  }
  return { deleted: (data ?? []).length > 0, issue: null };
}

async function loadActiveRules(accountId: string): Promise<IgCommentRule[]> {
  const { data, error } = await admin()
    .from('ig_comment_rules')
    .select(RULE_COLUMNS)
    .eq('account_id', accountId)
    .eq('is_active', true)
    .order('created_at', { ascending: true });
  if (error) throw new InstagramError('rules_load_failed');
  return ((data ?? []) as RuleRow[]).map(toRule);
}

// ---------------------------------------------------------------
// Webhook processing (called after signature verification; the route
// acks fast and runs this inline best-effort — errors are logged per
// event and never crash the ack).
// ---------------------------------------------------------------

async function loadAccountRowByIgUserId(
  igUserId: string
): Promise<IgAccountRow | null> {
  const { data, error } = await admin()
    .from('ig_accounts')
    .select(
      'id, account_id, ig_user_id, username, account_type, profile_picture_url, encrypted_access_token, token_expires_at, last_synced_at, last_error'
    )
    .eq('ig_user_id', igUserId)
    .maybeSingle();
  if (error) {
    if (!isMissingTable(error)) {
      console.error(
        '[instagram] webhook account lookup failed:',
        error.code ?? 'unknown'
      );
    }
    return null;
  }
  return (data as IgAccountRow | null) ?? null;
}

async function processMessageEvent(
  event: Extract<IgWebhookEvent, { kind: 'message' }>
): Promise<void> {
  // Echoes are our own sends reflected back — storing or replying to
  // them would loop. Same for anything sent by the business itself.
  if (event.isEcho || event.senderId === event.igUserId) return;
  const row = await loadAccountRowByIgUserId(event.igUserId);
  if (!row) {
    console.error('[instagram] DM for unconnected ig account; ignored');
    return;
  }
  const rawInbound = event.timestamp ? new Date(event.timestamp) : new Date();
  // Clamp clock-skewed future timestamps so the window can't extend
  // beyond 24h from receipt.
  const inboundAt = rawInbound.getTime() > Date.now() ? new Date() : rawInbound;
  const contact = await upsertContact(row, event.senderId, { inboundAt });
  if (!cleanIgLabel(contact.username) && !cleanIgLabel(contact.name)) {
    // DM webhooks carry only the numeric IGSID — fetch the real
    // username/name/photo now so the inbox never shows numbers.
    const profile = await fetchContactProfile(row, event.senderId).catch(
      () => null
    );
    if (profile) {
      await persistContactProfile(contact.id, profile).catch(() => undefined);
    }
  }
  const conversation = await upsertConversation(row, contact.id);
  const result = await recordMessage({
    row,
    conversationId: conversation.id,
    contactId: contact.id,
    mid: event.mid,
    direction: 'inbound',
    senderId: event.senderId,
    recipientId: event.recipientId,
    body: event.text,
    messageType: event.messageType,
  });
  if (result === 'duplicate') return; // redelivery: no double unread
  await touchConversation(
    conversation.id,
    event.text ?? `[${event.messageType}]`,
    conversation.unread_count + 1
  );
}

/** Meta allows ~750 private replies/hour; stay safely under it. */
const PRIVATE_REPLY_LIMIT_PER_HOUR = 600;

async function processCommentEvent(
  event: Extract<IgWebhookEvent, { kind: 'comment' }>
): Promise<void> {
  // Replies inside a thread must not re-trigger comment-to-DM
  // (incl. replies under our own public ack).
  if (event.parentId) return;
  const row = await loadAccountRowByIgUserId(event.igUserId);
  if (!row) {
    console.error('[instagram] comment for unconnected ig account; ignored');
    return;
  }
  // Expired token: do not burn the one-shot claim; reconnect first.
  if (
    row.token_expires_at &&
    new Date(row.token_expires_at).getTime() <= Date.now()
  ) {
    console.error(
      '[instagram] token expired; comment deferred, reconnect needed'
    );
    return;
  }

  // Claim the comment first: comment_id is unique, so exactly one
  // delivery can ever send the one allowed private reply. A unique
  // violation means redelivery (or an earlier attempt) — stop here.
  const { data: claimed, error: claimError } = await admin()
    .from('ig_comment_events')
    .insert({
      account_id: row.account_id,
      ig_account_id: row.id,
      comment_id: event.commentId,
      media_id: event.mediaId,
      commenter_id: event.commenterId,
      commenter_username: event.commenterUsername,
      comment_text: event.text.slice(0, 1000),
      status: 'received',
    })
    .select('id')
    .single();
  let eventId: string;
  if (claimError || !claimed) {
    if (!isUniqueViolation(claimError)) {
      console.error(
        '[instagram] comment claim failed:',
        claimError?.code ?? 'unknown'
      );
      return;
    }
    // Redelivery of a previously failed/stuck attempt: re-claim it
    // (CAS on status) instead of losing the lead forever. Sent /
    // no_match / ignored stay terminal.
    const { data: existing } = await admin()
      .from('ig_comment_events')
      .select('id, status, private_reply_id, updated_at')
      .eq('comment_id', event.commentId)
      .maybeSingle();
    const ex = existing as {
      id: string;
      status: string;
      private_reply_id: string | null;
      updated_at: string;
    } | null;
    const retryable =
      ex &&
      !ex.private_reply_id &&
      (ex.status === 'failed' ||
        ex.status === 'rate_limited' ||
        (ex.status === 'received' &&
          Date.now() - new Date(ex.updated_at).getTime() > 120_000));
    if (!retryable || !ex) return;
    const { data: reclaimed } = await admin()
      .from('ig_comment_events')
      .update({
        status: 'received',
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', ex.id)
      .eq('status', ex.status)
      .select('id')
      .maybeSingle();
    if (!reclaimed) return; // another delivery won the CAS
    eventId = ex.id;
  } else {
    eventId = (claimed as { id: string }).id;
  }
  const finish = async (patch: Record<string, unknown>) => {
    await admin()
      .from('ig_comment_events')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', eventId);
  };

  // Never DM ourselves for our own comments/replies.
  if (
    (event.commenterId && event.commenterId === event.igUserId) ||
    (event.commenterUsername &&
      row.username &&
      event.commenterUsername.toLowerCase() === row.username.toLowerCase())
  ) {
    await finish({ status: 'ignored' });
    return;
  }

  let rules: IgCommentRule[];
  try {
    rules = await loadActiveRules(row.account_id);
  } catch {
    await finish({ status: 'failed', error: 'rules_load_failed' });
    return;
  }
  const rule = findMatchingRule(rules, {
    text: event.text,
    mediaId: event.mediaId,
  });
  if (!rule) {
    await finish({ status: 'no_match' });
    return;
  }

  const limit = checkRateLimit(`ig-private-reply:${row.account_id}`, {
    limit: PRIVATE_REPLY_LIMIT_PER_HOUR,
    windowMs: 60 * 60 * 1000,
  });
  if (!limit.success) {
    await finish({ status: 'rate_limited', rule_id: rule.id });
    return;
  }

  const button =
    rule.buttonTitle && rule.buttonUrl
      ? { title: rule.buttonTitle, url: rule.buttonUrl }
      : null;
  let privateReplyId: string | null;
  try {
    privateReplyId = await sendPayload(
      row,
      buildPrivateReplyPayload(event.commentId, rule.privateDmText, button)
    );
  } catch (err) {
    await finish({
      status: 'failed',
      rule_id: rule.id,
      error: err instanceof InstagramError ? err.code : 'send_failed',
    });
    return;
  }

  // Optional public ack under the comment. Best-effort: the DM is
  // the deliverable, a failed public reply only annotates the log.
  let publicReplyId: string | null = null;
  let note: string | null = null;
  if (rule.publicReplyText) {
    try {
      const token = await usableToken(row);
      const body = await graphPostForm(
        `${encodeURIComponent(event.commentId)}/replies`,
        token,
        { message: rule.publicReplyText }
      );
      publicReplyId = typeof body.id === 'string' ? body.id : null;
    } catch (err) {
      note = `public_reply_failed:${err instanceof InstagramError ? err.code : 'unknown'}`;
    }
  }

  await finish({
    status: 'sent',
    rule_id: rule.id,
    private_reply_id: privateReplyId,
    public_reply_id: publicReplyId,
    error: note,
  });

  // Mirror the DM into the inbox so the thread exists when the
  // commenter replies. Best-effort; the send already happened.
  if (event.commenterId) {
    try {
      const contact = await upsertContact(row, event.commenterId, {
        username: event.commenterUsername,
      });
      const conversation = await upsertConversation(row, contact.id);
      await recordMessage({
        row,
        conversationId: conversation.id,
        contactId: contact.id,
        mid: privateReplyId,
        direction: 'outbound',
        senderId: row.ig_user_id,
        recipientId: event.commenterId,
        body: rule.privateDmText,
      });
      await touchConversation(conversation.id, rule.privateDmText);
    } catch (err) {
      console.error(
        '[instagram] private-reply mirror failed:',
        err instanceof InstagramError ? err.code : 'unknown'
      );
    }
  }
}

export async function processInstagramWebhookEvents(
  events: readonly IgWebhookEvent[]
): Promise<void> {
  for (const event of events) {
    try {
      if (event.kind === 'message') await processMessageEvent(event);
      else await processCommentEvent(event);
    } catch (err) {
      // One bad event must not lose the rest of the batch.
      console.error(
        '[instagram] webhook event failed:',
        err instanceof InstagramError ? err.code : 'unknown'
      );
    }
  }
}
