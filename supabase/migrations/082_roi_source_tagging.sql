-- Plan 3 ROI dashboard: lead source tagging + ad spend ledger.
--
-- contacts.source is the normalised acquisition channel used by the
-- ROI funnel (src/lib/plan3/roi.ts): whatsapp | instagram | meta_ads
-- | website | other. NULL means "not tagged yet" (the dashboard
-- buckets NULL under Other / untagged rather than inventing a
-- channel). contacts.source_detail keeps the free-text specifics
-- (campaign name, headline, "Google search", referral name, ...).
--
-- Backfill: contacts captured from a Click-to-WhatsApp ad already
-- carry referral_source JSONB (migration 063, written by the
-- WhatsApp webhook). Those are Meta ads by definition, so they are
-- tagged meta_ads with the ad headline / source type as detail.
-- Existing non-NULL source values are never overwritten.
--
-- plan3_ad_spend is the manual spend ledger the dashboard divides
-- by enquiries for CPL / ROAS (Meta Ads API sync can insert rows
-- here later; period_start/period_end let the UI prorate a spend
-- row across the selected date range). Tenancy / RLS / grants
-- follow the plan3 pattern from 079: members read (viewer+),
-- agent+ writes, anon gets nothing.

-- ============================================================
-- CONTACT SOURCE TAGGING
-- ============================================================
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS source_detail TEXT;

ALTER TABLE public.contacts
  DROP CONSTRAINT IF EXISTS contacts_source_check;
ALTER TABLE public.contacts
  ADD CONSTRAINT contacts_source_check
  CHECK (
    source IS NULL
    OR source IN ('whatsapp', 'instagram', 'meta_ads', 'website', 'other')
  );

ALTER TABLE public.contacts
  DROP CONSTRAINT IF EXISTS contacts_source_detail_length;
ALTER TABLE public.contacts
  ADD CONSTRAINT contacts_source_detail_length
  CHECK (source_detail IS NULL OR char_length(source_detail) <= 500);

-- Backfill from the CTWA referral payload (063) when that column
-- exists. Guarded so this migration also applies cleanly on a
-- database where 063 has not run yet.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'contacts'
      AND column_name = 'referral_source'
  ) THEN
    EXECUTE $backfill$
      UPDATE public.contacts
      SET
        source = 'meta_ads',
        source_detail = COALESCE(
          source_detail,
          NULLIF(btrim(referral_source ->> 'headline'), ''),
          NULLIF(btrim(referral_source ->> 'source_type'), ''),
          'Click-to-WhatsApp ad'
        )
      WHERE source IS NULL
        AND referral_source IS NOT NULL
        AND jsonb_typeof(referral_source) = 'object'
    $backfill$;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_contacts_account_source_created
  ON public.contacts (account_id, source, created_at DESC);

-- ============================================================
-- AD SPEND LEDGER
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plan3_ad_spend (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'meta_ads' CHECK (source IN (
    'whatsapp', 'instagram', 'meta_ads', 'website', 'other'
  )),
  amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
  period_start DATE NOT NULL DEFAULT CURRENT_DATE,
  period_end DATE NOT NULL DEFAULT CURRENT_DATE,
  campaign_name TEXT CHECK (
    campaign_name IS NULL OR char_length(campaign_name) <= 200
  ),
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plan3_ad_spend_period_order
    CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS plan3_ad_spend_account_source_period_idx
  ON public.plan3_ad_spend (account_id, source, period_start DESC);
CREATE INDEX IF NOT EXISTS plan3_ad_spend_account_period_idx
  ON public.plan3_ad_spend (account_id, period_start, period_end);

DROP TRIGGER IF EXISTS set_updated_at ON public.plan3_ad_spend;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan3_ad_spend
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS + grants (same shape as 079)
-- ============================================================
ALTER TABLE public.plan3_ad_spend ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plan3_ad_spend_select ON public.plan3_ad_spend;
CREATE POLICY plan3_ad_spend_select ON public.plan3_ad_spend
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS plan3_ad_spend_insert ON public.plan3_ad_spend;
CREATE POLICY plan3_ad_spend_insert ON public.plan3_ad_spend
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_ad_spend_update ON public.plan3_ad_spend;
CREATE POLICY plan3_ad_spend_update ON public.plan3_ad_spend
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS plan3_ad_spend_delete ON public.plan3_ad_spend;
CREATE POLICY plan3_ad_spend_delete ON public.plan3_ad_spend
  FOR DELETE USING (is_account_member(account_id, 'agent'));

REVOKE ALL ON TABLE public.plan3_ad_spend FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plan3_ad_spend
  TO authenticated;
GRANT ALL ON TABLE public.plan3_ad_spend TO service_role;
