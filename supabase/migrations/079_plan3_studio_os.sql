-- Plan 3 "Studio OS" tables: quotations, payment schedules, date
-- holds, follow-ups, lead scores, reviews/referrals, event/vendor
-- tasks, client portal links and per-account settings.
--
-- Tenancy / RLS follows the established pattern (017_account_sharing):
-- account members can SELECT (viewer+); INSERT/UPDATE/DELETE require
-- agent+. Public quotation / portal access by token must go through
-- service-role API routes that look the token up server-side — anon
-- gets no grants and no policies on any of these tables.
--
-- Same-account integrity follows 072: links to contacts use the
-- composite FK (contact_id, account_id) -> contacts(id, account_id),
-- and links to quotations use (quotation_id, account_id) ->
-- plan3_quotations(id, account_id), so a row can never point at
-- another account's contact/quotation even if account_id is spoofed.

-- ============================================================
-- QUOTATIONS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID,
  title TEXT NOT NULL DEFAULT 'Quotation',
  client_name TEXT,
  client_phone TEXT,
  event_date DATE,
  city TEXT,
  guests INTEGER CHECK (guests IS NULL OR guests > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
  -- [{ label, qty, unitPrice, amount? }] — see src/lib/plan3/core.ts
  items JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(items) = 'array'),
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  tax NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'sent', 'viewed', 'accepted', 'declined', 'expired'
  )),
  -- Unguessable token for the public quotation link (service-role
  -- lookup only; never exposed to anon via RLS/grants).
  public_token TEXT NOT NULL UNIQUE
    DEFAULT replace(gen_random_uuid()::text, '-', ''),
  viewed_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  terms TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_quotations_contact_same_account
    FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id)
    ON DELETE SET NULL (contact_id)
);

-- Target for composite same-account FKs from child tables.
CREATE UNIQUE INDEX IF NOT EXISTS plan3_quotations_id_account_key
  ON public.plan3_quotations (id, account_id);
CREATE INDEX IF NOT EXISTS plan3_quotations_account_status_idx
  ON public.plan3_quotations (account_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS plan3_quotations_account_event_date_idx
  ON public.plan3_quotations (account_id, event_date);
CREATE INDEX IF NOT EXISTS plan3_quotations_contact_idx
  ON public.plan3_quotations (contact_id) WHERE contact_id IS NOT NULL;

-- ============================================================
-- PAYMENTS (installments against a quotation)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL,
  label TEXT NOT NULL DEFAULT 'Payment',
  amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'paid', 'overdue', 'cancelled'
  )),
  paid_at TIMESTAMPTZ,
  method TEXT,
  upi_link TEXT,
  payment_link TEXT,
  reminder_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_payments_quotation_same_account
    FOREIGN KEY (quotation_id, account_id)
    REFERENCES public.plan3_quotations(id, account_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS plan3_payments_account_status_due_idx
  ON public.plan3_payments (account_id, status, due_date);
CREATE INDEX IF NOT EXISTS plan3_payments_quotation_idx
  ON public.plan3_payments (quotation_id, due_date);

-- ============================================================
-- DATE HOLDS (calendar availability; no hard unique on the date —
-- multiple holds per date are allowed, conflicts are resolved in
-- app logic, see dateConflict() in src/lib/plan3/core.ts)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_date_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  event_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'hold' CHECK (status IN (
    'hold', 'booked', 'blocked', 'released'
  )),
  contact_id UUID,
  quotation_id UUID,
  expires_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_date_holds_contact_same_account
    FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id)
    ON DELETE SET NULL (contact_id),
  CONSTRAINT plan3_date_holds_quotation_same_account
    FOREIGN KEY (quotation_id, account_id)
    REFERENCES public.plan3_quotations(id, account_id)
    ON DELETE SET NULL (quotation_id)
);

CREATE INDEX IF NOT EXISTS plan3_date_holds_account_date_status_idx
  ON public.plan3_date_holds (account_id, event_date, status);
CREATE INDEX IF NOT EXISTS plan3_date_holds_contact_idx
  ON public.plan3_date_holds (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS plan3_date_holds_quotation_idx
  ON public.plan3_date_holds (quotation_id) WHERE quotation_id IS NOT NULL;

-- ============================================================
-- FOLLOW-UPS (scheduled nudges; stop_on_reply cancels the rest of
-- a sequence when the contact replies — enforced in app logic)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  -- Suggested kinds (see followupPlan() in core.ts): quote_sent,
  -- quote_viewed, payment_due, event_reminder, review_request,
  -- reactivation, generic. Free text so new kinds need no migration.
  kind TEXT NOT NULL DEFAULT 'generic',
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'done', 'cancelled'
  )),
  message TEXT,
  stop_on_reply BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_followups_contact_same_account
    FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS plan3_followups_account_status_due_idx
  ON public.plan3_followups (account_id, status, due_at);
CREATE INDEX IF NOT EXISTS plan3_followups_contact_idx
  ON public.plan3_followups (contact_id, status, due_at);

-- ============================================================
-- LEAD SCORES (one current score per contact per account)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_lead_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  score INTEGER NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 100),
  band TEXT NOT NULL DEFAULT 'cold' CHECK (band IN ('hot', 'warm', 'cold')),
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(reasons) = 'array'),
  summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_lead_scores_contact_same_account
    FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id)
    ON DELETE CASCADE,
  UNIQUE (account_id, contact_id)
);

CREATE INDEX IF NOT EXISTS plan3_lead_scores_account_band_score_idx
  ON public.plan3_lead_scores (account_id, band, score DESC);

-- ============================================================
-- REVIEWS / REFERRALS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN (
    'requested', 'received', 'private_feedback'
  )),
  google_review_url TEXT,
  referral_code TEXT,
  -- Free text: the referral code (or name) that brought this client in.
  referred_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_reviews_contact_same_account
    FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS plan3_reviews_account_status_idx
  ON public.plan3_reviews (account_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS plan3_reviews_contact_idx
  ON public.plan3_reviews (contact_id);
CREATE UNIQUE INDEX IF NOT EXISTS plan3_reviews_account_referral_code_key
  ON public.plan3_reviews (account_id, referral_code)
  WHERE referral_code IS NOT NULL;

-- ============================================================
-- EVENT / VENDOR TASKS
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_event_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  quotation_id UUID,
  title TEXT NOT NULL,
  vendor TEXT,
  -- Free text (team-member name); not an FK so tasks can be assigned
  -- to people without CRM logins.
  assignee TEXT,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN (
    'todo', 'doing', 'done'
  )),
  vendor_amount NUMERIC(14,2) CHECK (vendor_amount IS NULL OR vendor_amount >= 0),
  vendor_paid NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (vendor_paid >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_event_tasks_quotation_same_account
    FOREIGN KEY (quotation_id, account_id)
    REFERENCES public.plan3_quotations(id, account_id)
    ON DELETE SET NULL (quotation_id)
);

CREATE INDEX IF NOT EXISTS plan3_event_tasks_account_status_due_idx
  ON public.plan3_event_tasks (account_id, status, due_date);
CREATE INDEX IF NOT EXISTS plan3_event_tasks_quotation_idx
  ON public.plan3_event_tasks (quotation_id) WHERE quotation_id IS NOT NULL;

-- ============================================================
-- CLIENT PORTAL LINKS (tokenised, expiring; service-role lookup)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_portal_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID,
  quotation_id UUID,
  token TEXT NOT NULL UNIQUE
    DEFAULT replace(gen_random_uuid()::text, '-', ''),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_portal_links_contact_same_account
    FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id)
    ON DELETE CASCADE,
  CONSTRAINT plan3_portal_links_quotation_same_account
    FOREIGN KEY (quotation_id, account_id)
    REFERENCES public.plan3_quotations(id, account_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS plan3_portal_links_account_idx
  ON public.plan3_portal_links (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS plan3_portal_links_contact_idx
  ON public.plan3_portal_links (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS plan3_portal_links_quotation_idx
  ON public.plan3_portal_links (quotation_id) WHERE quotation_id IS NOT NULL;

-- ============================================================
-- SETTINGS (one row per account)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE
    REFERENCES public.accounts(id) ON DELETE CASCADE,
  google_review_url TEXT,
  upi_id TEXT,
  min_budget NUMERIC(14,2) CHECK (min_budget IS NULL OR min_budget >= 0),
  languages TEXT[] NOT NULL DEFAULT '{}'::text[],
  -- Missed-call auto-reply stays off until the account records how
  -- caller consent was obtained (consent note below).
  missed_call_enabled BOOLEAN NOT NULL DEFAULT false,
  missed_call_consent_note TEXT,
  -- Reactivation campaigns may only message opted-in contacts.
  reactivation_opt_in_only BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- updated_at triggers (reuses update_updated_at_column() from 001)
-- ============================================================
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_quotations;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_quotations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_payments;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_payments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_date_holds;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_date_holds
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_followups;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_followups
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_lead_scores;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_lead_scores
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_reviews;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_reviews
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_event_tasks;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_event_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_portal_links;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_portal_links
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS: members read (viewer+), agent+ writes — same shape as the
-- contacts/deals policies in 017_account_sharing.
-- ============================================================
ALTER TABLE public.plan3_quotations  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_payments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_date_holds  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_followups   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_lead_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_reviews     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_event_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_portal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan3_settings    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plan3_quotations_select ON public.plan3_quotations;
CREATE POLICY plan3_quotations_select ON public.plan3_quotations
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_quotations_insert ON public.plan3_quotations;
CREATE POLICY plan3_quotations_insert ON public.plan3_quotations
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_quotations_update ON public.plan3_quotations;
CREATE POLICY plan3_quotations_update ON public.plan3_quotations
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_quotations_delete ON public.plan3_quotations;
CREATE POLICY plan3_quotations_delete ON public.plan3_quotations
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_payments_select ON public.plan3_payments;
CREATE POLICY plan3_payments_select ON public.plan3_payments
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_payments_insert ON public.plan3_payments;
CREATE POLICY plan3_payments_insert ON public.plan3_payments
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_payments_update ON public.plan3_payments;
CREATE POLICY plan3_payments_update ON public.plan3_payments
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_payments_delete ON public.plan3_payments;
CREATE POLICY plan3_payments_delete ON public.plan3_payments
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_date_holds_select ON public.plan3_date_holds;
CREATE POLICY plan3_date_holds_select ON public.plan3_date_holds
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_date_holds_insert ON public.plan3_date_holds;
CREATE POLICY plan3_date_holds_insert ON public.plan3_date_holds
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_date_holds_update ON public.plan3_date_holds;
CREATE POLICY plan3_date_holds_update ON public.plan3_date_holds
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_date_holds_delete ON public.plan3_date_holds;
CREATE POLICY plan3_date_holds_delete ON public.plan3_date_holds
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_followups_select ON public.plan3_followups;
CREATE POLICY plan3_followups_select ON public.plan3_followups
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_followups_insert ON public.plan3_followups;
CREATE POLICY plan3_followups_insert ON public.plan3_followups
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_followups_update ON public.plan3_followups;
CREATE POLICY plan3_followups_update ON public.plan3_followups
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_followups_delete ON public.plan3_followups;
CREATE POLICY plan3_followups_delete ON public.plan3_followups
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_lead_scores_select ON public.plan3_lead_scores;
CREATE POLICY plan3_lead_scores_select ON public.plan3_lead_scores
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_lead_scores_insert ON public.plan3_lead_scores;
CREATE POLICY plan3_lead_scores_insert ON public.plan3_lead_scores
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_lead_scores_update ON public.plan3_lead_scores;
CREATE POLICY plan3_lead_scores_update ON public.plan3_lead_scores
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_lead_scores_delete ON public.plan3_lead_scores;
CREATE POLICY plan3_lead_scores_delete ON public.plan3_lead_scores
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_reviews_select ON public.plan3_reviews;
CREATE POLICY plan3_reviews_select ON public.plan3_reviews
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_reviews_insert ON public.plan3_reviews;
CREATE POLICY plan3_reviews_insert ON public.plan3_reviews
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_reviews_update ON public.plan3_reviews;
CREATE POLICY plan3_reviews_update ON public.plan3_reviews
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_reviews_delete ON public.plan3_reviews;
CREATE POLICY plan3_reviews_delete ON public.plan3_reviews
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_event_tasks_select ON public.plan3_event_tasks;
CREATE POLICY plan3_event_tasks_select ON public.plan3_event_tasks
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_event_tasks_insert ON public.plan3_event_tasks;
CREATE POLICY plan3_event_tasks_insert ON public.plan3_event_tasks
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_event_tasks_update ON public.plan3_event_tasks;
CREATE POLICY plan3_event_tasks_update ON public.plan3_event_tasks
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_event_tasks_delete ON public.plan3_event_tasks;
CREATE POLICY plan3_event_tasks_delete ON public.plan3_event_tasks
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_portal_links_select ON public.plan3_portal_links;
CREATE POLICY plan3_portal_links_select ON public.plan3_portal_links
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_portal_links_insert ON public.plan3_portal_links;
CREATE POLICY plan3_portal_links_insert ON public.plan3_portal_links
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_portal_links_update ON public.plan3_portal_links;
CREATE POLICY plan3_portal_links_update ON public.plan3_portal_links
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_portal_links_delete ON public.plan3_portal_links;
CREATE POLICY plan3_portal_links_delete ON public.plan3_portal_links
  FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS plan3_settings_select ON public.plan3_settings;
CREATE POLICY plan3_settings_select ON public.plan3_settings
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_settings_insert ON public.plan3_settings;
CREATE POLICY plan3_settings_insert ON public.plan3_settings
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_settings_update ON public.plan3_settings;
CREATE POLICY plan3_settings_update ON public.plan3_settings
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_settings_delete ON public.plan3_settings;
CREATE POLICY plan3_settings_delete ON public.plan3_settings
  FOR DELETE USING (is_account_member(account_id, 'agent'));

-- ============================================================
-- Grants (explicit, matching 064): authenticated CRUD gated by RLS
-- above, service_role full access for token/API routes, anon none.
-- ============================================================
REVOKE ALL ON TABLE
  public.plan3_quotations, public.plan3_payments, public.plan3_date_holds,
  public.plan3_followups, public.plan3_lead_scores, public.plan3_reviews,
  public.plan3_event_tasks, public.plan3_portal_links, public.plan3_settings
  FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.plan3_quotations, public.plan3_payments, public.plan3_date_holds,
  public.plan3_followups, public.plan3_lead_scores, public.plan3_reviews,
  public.plan3_event_tasks, public.plan3_portal_links, public.plan3_settings
  TO authenticated;
GRANT ALL ON TABLE
  public.plan3_quotations, public.plan3_payments, public.plan3_date_holds,
  public.plan3_followups, public.plan3_lead_scores, public.plan3_reviews,
  public.plan3_event_tasks, public.plan3_portal_links, public.plan3_settings
  TO service_role;
