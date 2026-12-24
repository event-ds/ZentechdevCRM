-- ============================================================
-- 080_plan_tiers.sql — Plan tiers (1 / 2 / 3) + Plan 3 gating
--
-- Adds `accounts.plan_tier` (integer, default 1, check 1..3).
-- Every existing account lands on Plan 1; ZenTechDev upgrades an
-- account manually (ZenDev plan API / service role / SQL editor).
-- Clients must never be able to raise their own tier, enforced
-- three ways:
--   1. Column privileges — table-level UPDATE is revoked from
--      `authenticated`/`anon` and re-granted column-by-column for
--      every accounts column EXCEPT plan_tier (and id /
--      owner_user_id / created_at, which clients should not be
--      rewriting either). NOTE: a column added to `accounts` by a
--      LATER migration will not be client-updatable until it is
--      granted explicitly — that is deliberate, grant it in that
--      migration if clients need to write it.
--   2. A BEFORE INSERT/UPDATE trigger that raises unless the
--      caller is the service role (JWT role claim) or a direct
--      database session (SQL editor / psql / migrations, where
--      there is no JWT claim and current_user is not
--      anon/authenticated). This also covers SECURITY DEFINER
--      functions a client might call: the JWT claim is checked,
--      not current_user, so definer rights do not bypass it.
--   3. RLS on the Plan 3 tables (migration 079): every existing
--      policy on plan3_* is dropped and replaced with
--      membership + plan_tier >= 3 policies, so a Plan 1/2
--      account cannot read or write Plan 3 data even directly
--      through PostgREST. Service role bypasses RLS as usual
--      (server-side engines / webhooks keep working).
--
-- Tables from 079 that do not exist yet (or have no account_id
-- column) are skipped with a NOTICE, so this migration is safe to
-- run before/after 079 — but if it runs BEFORE 079 creates the
-- tables, re-run it after 079 so the policies get replaced.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- ============================================================
-- COLUMN
-- ============================================================
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS plan_tier INTEGER NOT NULL DEFAULT 1;

-- Existing rows already received the default (1) when the column
-- was added; heal any NULLs if the column pre-existed without one.
UPDATE accounts SET plan_tier = 1 WHERE plan_tier IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'accounts_plan_tier_check'
      AND conrelid = 'public.accounts'::regclass
  ) THEN
    ALTER TABLE accounts
      ADD CONSTRAINT accounts_plan_tier_check
      CHECK (plan_tier BETWEEN 1 AND 3);
  END IF;
END $$;

ALTER TABLE accounts ALTER COLUMN plan_tier SET DEFAULT 1;
ALTER TABLE accounts ALTER COLUMN plan_tier SET NOT NULL;

-- ============================================================
-- HELPER: account_plan_tier(uuid)
--
-- SECURITY DEFINER (like is_account_member) so policy bodies can
-- read `accounts` without recursive RLS evaluation. Unknown
-- account -> 1 (lowest tier; membership checks deny anyway).
-- ============================================================
CREATE OR REPLACE FUNCTION account_plan_tier(target_account_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT a.plan_tier FROM accounts a WHERE a.id = target_account_id),
    1
  );
$$;

ALTER FUNCTION account_plan_tier(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION account_plan_tier(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION account_plan_tier(UUID) TO authenticated, service_role;

-- ============================================================
-- TRIGGER GUARD: only service role / direct DB sessions may set
-- or change plan_tier.
-- ============================================================
CREATE OR REPLACE FUNCTION guard_account_plan_tier()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  jwt_role TEXT;
BEGIN
  -- INSERTs at the default (1) are always fine (signup flow);
  -- anything else, and any UPDATE that changes the tier, is gated.
  IF TG_OP = 'UPDATE' AND NEW.plan_tier IS NOT DISTINCT FROM OLD.plan_tier THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.plan_tier = 1 THEN
    RETURN NEW;
  END IF;

  -- Role claim from the request JWT (what auth.role() reads).
  -- Read directly so this does not depend on the auth schema
  -- helper existing, and so SECURITY DEFINER callers are still
  -- judged by the end-user's claim, not the function owner.
  jwt_role := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';

  IF jwt_role = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- No JWT claim = direct database session (Supabase SQL editor,
  -- psql, migrations). Allow unless the session itself connected
  -- as the anon/authenticated API roles.
  IF jwt_role IS NULL AND current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'accounts.plan_tier can only be changed by ZenTechDev (service role)'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS guard_plan_tier ON accounts;
CREATE TRIGGER guard_plan_tier
  BEFORE INSERT OR UPDATE OF plan_tier ON accounts
  FOR EACH ROW EXECUTE FUNCTION guard_account_plan_tier();

-- ============================================================
-- COLUMN PRIVILEGES
--
-- A table-level UPDATE grant covers every column and cannot be
-- narrowed by a column-level REVOKE, so: revoke table UPDATE,
-- then grant UPDATE back on each column clients may write.
-- ============================================================
REVOKE UPDATE ON accounts FROM authenticated, anon;

DO $$
DECLARE
  col TEXT;
BEGIN
  FOR col IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'accounts'
      AND column_name NOT IN ('id', 'owner_user_id', 'created_at', 'plan_tier')
  LOOP
    EXECUTE format('GRANT UPDATE (%I) ON accounts TO authenticated', col);
  END LOOP;
END $$;

-- Explicit, for the record (no-ops if never granted at column level).
REVOKE UPDATE (plan_tier) ON accounts FROM authenticated, anon;

-- ============================================================
-- PLAN 3 TABLES: membership + plan_tier >= 3
--
-- Drops ALL existing policies on each plan3_* table (079's
-- member-access policies included) and recreates them gated.
-- Viewers may read; agents+ may write (same convention as 017).
-- ============================================================
DO $$
DECLARE
  t TEXT;
  pol RECORD;
  plan3_tables TEXT[] := ARRAY[
    'plan3_quotations',
    'plan3_payments',
    'plan3_date_holds',
    'plan3_followups',
    'plan3_lead_scores',
    'plan3_reviews',
    'plan3_event_tasks',
    'plan3_portal_links',
    'plan3_settings'
  ];
BEGIN
  FOREACH t IN ARRAY plan3_tables LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE '080_plan_tiers: % does not exist yet, skipping (re-run after 079)', t;
      CONTINUE;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t
        AND column_name = 'account_id'
    ) THEN
      RAISE NOTICE '080_plan_tiers: % has no account_id column, skipping', t;
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM anon', t);
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE %I TO service_role', t);

    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', pol.policyname, t);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY plan3_member_access_select ON %I '
      'FOR SELECT TO authenticated '
      'USING (is_account_member(account_id) '
      '       AND account_plan_tier(account_id) >= 3)', t);
    EXECUTE format(
      'CREATE POLICY plan3_member_access_insert ON %I '
      'FOR INSERT TO authenticated '
      'WITH CHECK (is_account_member(account_id, ''agent'') '
      '            AND account_plan_tier(account_id) >= 3)', t);
    EXECUTE format(
      'CREATE POLICY plan3_member_access_update ON %I '
      'FOR UPDATE TO authenticated '
      'USING (is_account_member(account_id, ''agent'') '
      '       AND account_plan_tier(account_id) >= 3) '
      'WITH CHECK (is_account_member(account_id, ''agent'') '
      '            AND account_plan_tier(account_id) >= 3)', t);
    EXECUTE format(
      'CREATE POLICY plan3_member_access_delete ON %I '
      'FOR DELETE TO authenticated '
      'USING (is_account_member(account_id, ''agent'') '
      '       AND account_plan_tier(account_id) >= 3)', t);
  END LOOP;
END $$;
