-- Instagram comment-to-DM: 'any' match type — every comment on the
-- scoped post(s) triggers the private DM, no keyword needed.
-- keyword is stored as '' for 'any' rules (column stays NOT NULL).
-- Existing 'exact'/'contains' keyword rules are unchanged. All
-- webhook guards (own-account skip, unique comment claim = one
-- private reply per comment, rate limit) apply as before.

ALTER TABLE public.ig_comment_rules
  DROP CONSTRAINT IF EXISTS ig_comment_rules_match_type_check;

ALTER TABLE public.ig_comment_rules
  ADD CONSTRAINT ig_comment_rules_match_type_check
  CHECK (match_type IN ('exact', 'contains', 'any'));

COMMENT ON COLUMN public.ig_comment_rules.match_type IS
  'exact = whole comment equals a keyword; contains = keyword as whole word anywhere; any = every comment triggers (keyword stored as empty string).';
