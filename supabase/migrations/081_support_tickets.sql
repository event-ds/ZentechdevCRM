-- ============================================================
-- 081_support_tickets.sql — Support tickets (post-AI escalation)
--
-- Tickets exist ONLY for problems the AI help chatbot already
-- tried to solve and could not:
--
--   ai_attempted -> unresolved_escalated -> human_assigned -> resolved
--
-- A ticket is normally created directly in `unresolved_escalated`
-- (the API requires the chatbot's `ai_answer` + an explicit
-- unresolved flag); `ai_attempted` covers a row created while the
-- client is still deciding whether the AI answer solved it. The
-- human queue is the ZenTechDev support team working in Muse
-- (`assigned_team = 'zentechdev-support-muse'`); human takeover
-- (`human_assigned`) is only reachable after escalation.
--
-- Tenancy / RLS follows 017/079: account members read their own
-- account's tickets and may create tickets / add client messages.
-- Clients get NO update/delete: status changes, ai_answer writes
-- and team/ai messages go through the service role (ZenDev-gated
-- API route), so a client cannot self-assign, self-resolve, or
-- forge a team reply through PostgREST. Insert policies also pin
-- created_by, the starting status, assigned_team and plan_tier
-- (via account_plan_tier() from 080) so queue routing cannot be
-- spoofed. Team access is service-role only — there is no team
-- membership in client accounts to key a policy on.
--
-- support_messages carries a denormalized account_id with a
-- composite FK (ticket_id, account_id) -> support_tickets, the
-- same-account pattern from 072/079, so RLS needs no join and a
-- message can never attach to another account's ticket.
--
-- Also extends notifications.type with 'support_ticket' so the
-- API can drop a confirmation row for the ticket creator
-- (service-role insert, best-effort; notificationText() already
-- falls back to stored title/body for non-assignment types).
--
-- Depends on 017 (is_account_member), 027 (notifications),
-- 080 (accounts.plan_tier + account_plan_tier). Idempotent.
-- ============================================================

-- ============================================================
-- SUPPORT TICKETS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Snapshot of accounts.plan_tier at creation (queue lane / SLA).
  plan_tier INTEGER NOT NULL DEFAULT 1 CHECK (plan_tier BETWEEN 1 AND 3),
  lang TEXT NOT NULL DEFAULT 'en'
    CHECK (char_length(lang) BETWEEN 2 AND 12),
  subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 5000),
  -- The chatbot's attempted answer that failed to solve it.
  -- NULL only when the AI was attempted but produced no answer.
  ai_answer TEXT CHECK (ai_answer IS NULL OR char_length(ai_answer) <= 10000),
  status TEXT NOT NULL DEFAULT 'unresolved_escalated' CHECK (status IN (
    'ai_attempted', 'unresolved_escalated', 'human_assigned', 'resolved'
  )),
  assigned_team TEXT NOT NULL DEFAULT 'zentechdev-support-muse',
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'high')),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Target for the composite same-account FK from support_messages.
CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_id_account_key
  ON public.support_tickets (id, account_id);
CREATE INDEX IF NOT EXISTS support_tickets_account_status_idx
  ON public.support_tickets (account_id, status, created_at DESC);
-- The Muse support queue: escalated/assigned, high priority first.
CREATE INDEX IF NOT EXISTS support_tickets_queue_idx
  ON public.support_tickets (assigned_team, status, priority, created_at)
  WHERE status IN ('unresolved_escalated', 'human_assigned');

-- ============================================================
-- SUPPORT MESSAGES (thread: client / ai / team)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('client', 'ai', 'team')),
  sender_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT support_messages_ticket_same_account
    FOREIGN KEY (ticket_id, account_id)
    REFERENCES public.support_tickets(id, account_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS support_messages_ticket_idx
  ON public.support_messages (ticket_id, created_at);

-- updated_at trigger (reuses update_updated_at_column() from 001)
DROP TRIGGER IF EXISTS set_updated_at ON public.support_tickets;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS + GRANTS
-- Members: SELECT + INSERT (own account, pinned fields).
-- No client UPDATE/DELETE — team/status writes are service-role.
-- ============================================================
ALTER TABLE public.support_tickets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.support_tickets  FROM anon;
REVOKE ALL ON TABLE public.support_messages FROM anon;
GRANT SELECT, INSERT ON TABLE public.support_tickets  TO authenticated;
GRANT SELECT, INSERT ON TABLE public.support_messages TO authenticated;
GRANT ALL ON TABLE public.support_tickets  TO service_role;
GRANT ALL ON TABLE public.support_messages TO service_role;

DROP POLICY IF EXISTS support_tickets_select ON public.support_tickets;
CREATE POLICY support_tickets_select ON public.support_tickets
  FOR SELECT TO authenticated
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS support_tickets_insert ON public.support_tickets;
CREATE POLICY support_tickets_insert ON public.support_tickets
  FOR INSERT TO authenticated
  WITH CHECK (
    is_account_member(account_id)
    AND created_by = auth.uid()
    -- Clients may only enter the flow before human takeover;
    -- human_assigned / resolved are team-only (service role).
    AND status IN ('ai_attempted', 'unresolved_escalated')
    AND assigned_team = 'zentechdev-support-muse'
    AND plan_tier = account_plan_tier(account_id)
    AND resolved_at IS NULL
  );

DROP POLICY IF EXISTS support_messages_select ON public.support_messages;
CREATE POLICY support_messages_select ON public.support_messages
  FOR SELECT TO authenticated
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS support_messages_insert ON public.support_messages;
CREATE POLICY support_messages_insert ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    is_account_member(account_id)
    -- Clients can only post as themselves; 'ai' and 'team'
    -- messages are inserted by the service role only.
    AND sender = 'client'
    AND sender_user_id = auth.uid()
  );

-- ============================================================
-- NOTIFICATIONS: allow the 'support_ticket' type
-- (027 pinned type to 'conversation_assigned' only; rows are
-- still created exclusively server-side — no client INSERT
-- policy is added here.)
-- ============================================================
DO $$
DECLARE
  con RECORD;
BEGIN
  IF to_regclass('public.notifications') IS NULL THEN
    RAISE NOTICE '081_support_tickets: notifications table missing, skipping type extension';
    RETURN;
  END IF;

  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%type%'
      AND pg_get_constraintdef(c.oid) LIKE '%conversation_assigned%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.notifications DROP CONSTRAINT %I', con.conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'notifications_type_check'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_type_check
      CHECK (type IN ('conversation_assigned', 'support_ticket'));
  END IF;
END $$;
