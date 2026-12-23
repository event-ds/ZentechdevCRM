-- Meta Ads (Marketing API, ads_read) connection per CRM account.
-- The access token is stored AES-256-GCM encrypted by the app
-- (ENCRYPTION_KEY keyring) and is never readable by anon/authenticated:
-- column-level grants below exclude encrypted_access_token, and all
-- writes go through the service role in /api/meta-ads/* routes.
CREATE TABLE IF NOT EXISTS public.meta_ads_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES public.accounts(id) ON DELETE CASCADE,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ad_account_id TEXT NOT NULL,
  ad_account_name TEXT,
  currency TEXT,
  available_ad_accounts JSONB NOT NULL DEFAULT '[]'::jsonb,
  encrypted_access_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.meta_ads_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Account members can view meta ads connection"
  ON public.meta_ads_connections;
CREATE POLICY "Account members can view meta ads connection"
  ON public.meta_ads_connections FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.user_id = auth.uid()
        AND profiles.account_id = meta_ads_connections.account_id
    )
  );

REVOKE ALL ON TABLE public.meta_ads_connections FROM anon, authenticated;
GRANT SELECT (
  id, account_id, connected_by, ad_account_id, ad_account_name, currency,
  available_ad_accounts, token_expires_at, last_synced_at, last_error,
  created_at, updated_at
) ON TABLE public.meta_ads_connections TO authenticated;
