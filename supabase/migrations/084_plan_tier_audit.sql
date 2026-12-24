-- 084_plan_tier_audit.sql — audit log + atomic plan switch (ZenDev only)
-- Run after 080. Idempotent.
CREATE TABLE IF NOT EXISTS plan_tier_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  from_tier INTEGER NOT NULL CHECK (from_tier BETWEEN 1 AND 3),
  to_tier INTEGER NOT NULL CHECK (to_tier BETWEEN 1 AND 3),
  actor_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_tier_audit_account_created_idx
  ON plan_tier_audit (account_id, created_at DESC);
ALTER TABLE plan_tier_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE plan_tier_audit FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE plan_tier_audit TO service_role;

CREATE OR REPLACE FUNCTION switch_account_plan_tier(
  p_account_id UUID, p_plan_tier INTEGER, p_actor_user_id UUID DEFAULT NULL
) RETURNS TABLE (account_id UUID, from_tier INTEGER, to_tier INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old_tier INTEGER;
BEGIN
  IF p_plan_tier NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'plan_tier must be 1, 2 or 3' USING ERRCODE='check_violation';
  END IF;
  SELECT a.plan_tier INTO old_tier FROM accounts a WHERE a.id=p_account_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF old_tier <> p_plan_tier THEN
    UPDATE accounts SET plan_tier=p_plan_tier WHERE id=p_account_id;
    INSERT INTO plan_tier_audit(account_id,from_tier,to_tier,actor_user_id)
      VALUES (p_account_id,old_tier,p_plan_tier,p_actor_user_id);
  END IF;
  RETURN QUERY SELECT p_account_id, old_tier, p_plan_tier;
END $$;
REVOKE ALL ON FUNCTION switch_account_plan_tier(UUID,INTEGER,UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION switch_account_plan_tier(UUID,INTEGER,UUID) TO service_role;
