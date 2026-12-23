-- Instagram channel (Instagram Login, official API only) +
-- Comment-to-DM keyword rules, per CRM account.
--
-- The long-lived Instagram access token is stored AES-256-GCM
-- encrypted by the app (ENCRYPTION_KEY keyring) and is never readable
-- by anon/authenticated: column-level grants below exclude
-- encrypted_access_token, and all writes go through the service role
-- in /api/instagram/* routes (same pattern as 075_meta_ads_connections).
--
-- Idempotency guards the webhook relies on:
--   * ig_messages.mid is unique — a redelivered DM is a no-op.
--   * ig_comment_events.comment_id is unique — Meta allows exactly
--     one private reply per comment, so a comment can only ever be
--     claimed (and DM'd) once, even under webhook redelivery.

CREATE TABLE IF NOT EXISTS public.ig_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES public.accounts(id) ON DELETE CASCADE,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ig_user_id TEXT NOT NULL,
  username TEXT,
  account_type TEXT,
  profile_picture_url TEXT,
  encrypted_access_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One Instagram professional account can only be wired to one CRM
-- account at a time; connecting it elsewhere must disconnect first.
CREATE UNIQUE INDEX IF NOT EXISTS ig_accounts_ig_user_id_key
  ON public.ig_accounts (ig_user_id);

CREATE TABLE IF NOT EXISTS public.ig_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  ig_account_id UUID NOT NULL REFERENCES public.ig_accounts(id) ON DELETE CASCADE,
  -- Instagram-scoped id (IGSID) of the person messaging us.
  igsid TEXT NOT NULL,
  username TEXT,
  name TEXT,
  profile_pic TEXT,
  last_inbound_at TIMESTAMPTZ,
  -- 24-hour messaging window: inbound resets it; sends outside it are
  -- rejected by Meta, so the UI/API check this before replying.
  window_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ig_account_id, igsid)
);

CREATE TABLE IF NOT EXISTS public.ig_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  ig_account_id UUID NOT NULL REFERENCES public.ig_accounts(id) ON DELETE CASCADE,
  ig_contact_id UUID NOT NULL UNIQUE REFERENCES public.ig_contacts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  last_message_at TIMESTAMPTZ,
  last_message_preview TEXT,
  unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ig_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  ig_account_id UUID NOT NULL REFERENCES public.ig_accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.ig_conversations(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.ig_contacts(id) ON DELETE CASCADE,
  -- Meta message id; unique so webhook redelivery dedupes. Nullable
  -- only for locally-recorded sends where Meta returned no id.
  mid TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_id TEXT,
  recipient_id TEXT,
  body TEXT,
  message_type TEXT NOT NULL DEFAULT 'text',
  is_echo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ig_messages_mid_key
  ON public.ig_messages (mid) WHERE mid IS NOT NULL;
CREATE INDEX IF NOT EXISTS ig_messages_conversation_created_idx
  ON public.ig_messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ig_conversations_account_last_message_idx
  ON public.ig_conversations (account_id, last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS ig_contacts_account_idx
  ON public.ig_contacts (account_id);

CREATE TABLE IF NOT EXISTS public.ig_comment_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- SET NULL (not CASCADE) so disconnecting Instagram keeps the rules
  -- for reconnect; matching resolves the live account via account_id.
  ig_account_id UUID REFERENCES public.ig_accounts(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  keyword TEXT NOT NULL,
  match_type TEXT NOT NULL DEFAULT 'exact' CHECK (match_type IN ('exact', 'contains')),
  -- NULL = every post/reel; otherwise only this media id triggers.
  media_id TEXT,
  public_reply_text TEXT,
  private_dm_text TEXT NOT NULL,
  button_title TEXT,
  button_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ig_comment_rules_account_active_idx
  ON public.ig_comment_rules (account_id, is_active);

CREATE TABLE IF NOT EXISTS public.ig_comment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  ig_account_id UUID REFERENCES public.ig_accounts(id) ON DELETE SET NULL,
  rule_id UUID REFERENCES public.ig_comment_rules(id) ON DELETE SET NULL,
  -- Unique: the one-private-reply-per-comment claim.
  comment_id TEXT NOT NULL UNIQUE,
  media_id TEXT,
  commenter_id TEXT,
  commenter_username TEXT,
  comment_text TEXT,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN (
    'received', 'no_match', 'ignored', 'sent', 'failed', 'rate_limited'
  )),
  private_reply_id TEXT,
  public_reply_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ig_comment_events_account_created_idx
  ON public.ig_comment_events (account_id, created_at DESC);

-- RLS: account members can read their own rows. Writes are
-- service-role only (API routes enforce role before writing), so no
-- INSERT/UPDATE/DELETE policies or grants for authenticated.
ALTER TABLE public.ig_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ig_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ig_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ig_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ig_comment_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ig_comment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Account members can view ig account" ON public.ig_accounts;
CREATE POLICY "Account members can view ig account"
  ON public.ig_accounts FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS "Account members can view ig contacts" ON public.ig_contacts;
CREATE POLICY "Account members can view ig contacts"
  ON public.ig_contacts FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS "Account members can view ig conversations" ON public.ig_conversations;
CREATE POLICY "Account members can view ig conversations"
  ON public.ig_conversations FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS "Account members can view ig messages" ON public.ig_messages;
CREATE POLICY "Account members can view ig messages"
  ON public.ig_messages FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS "Account members can view ig comment rules" ON public.ig_comment_rules;
CREATE POLICY "Account members can view ig comment rules"
  ON public.ig_comment_rules FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS "Account members can view ig comment events" ON public.ig_comment_events;
CREATE POLICY "Account members can view ig comment events"
  ON public.ig_comment_events FOR SELECT
  USING (is_account_member(account_id));

REVOKE ALL ON TABLE public.ig_accounts FROM anon, authenticated;
GRANT SELECT (
  id, account_id, connected_by, ig_user_id, username, account_type,
  profile_picture_url, token_expires_at, scopes, last_synced_at,
  last_error, created_at, updated_at
) ON TABLE public.ig_accounts TO authenticated;

REVOKE ALL ON TABLE public.ig_contacts FROM anon, authenticated;
GRANT SELECT ON TABLE public.ig_contacts TO authenticated;

REVOKE ALL ON TABLE public.ig_conversations FROM anon, authenticated;
GRANT SELECT ON TABLE public.ig_conversations TO authenticated;

REVOKE ALL ON TABLE public.ig_messages FROM anon, authenticated;
GRANT SELECT ON TABLE public.ig_messages TO authenticated;

REVOKE ALL ON TABLE public.ig_comment_rules FROM anon, authenticated;
GRANT SELECT ON TABLE public.ig_comment_rules TO authenticated;

REVOKE ALL ON TABLE public.ig_comment_events FROM anon, authenticated;
GRANT SELECT ON TABLE public.ig_comment_events TO authenticated;
