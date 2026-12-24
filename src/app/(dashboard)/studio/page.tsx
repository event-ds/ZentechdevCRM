import { StudioClient } from '@/components/plan3/studio-client';
import { PlanLock } from '@/components/plan3/plan-lock';
import { createClient } from '@/lib/supabase/server';
import { normalizePlanTier } from '@/lib/plan-gate';

export const dynamic = 'force-dynamic';

/** Plan 3 Studio hub — server plan gate + RLS (migration 080). */
export default async function StudioPage() {
  let tier = 1;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('account_id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (profile?.account_id) {
        const { data: account } = await supabase
          .from('accounts')
          .select('plan_tier')
          .eq('id', profile.account_id)
          .maybeSingle();
        tier = normalizePlanTier(account?.plan_tier);
      }
    }
  } catch {
    tier = 1;
  }
  if (tier < 3) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <PlanLock currentTier={tier} feature="studio" />
      </div>
    );
  }
  return <StudioClient />;
}
