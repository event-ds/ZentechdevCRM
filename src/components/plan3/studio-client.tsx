'use client';

/**
 * Plan 3 "Studio" hub — quotations, payments, date holds, follow-ups,
 * lead scores, reviews, event tasks and ROI in one mobile-native page.
 *
 * Data: plan3_* tables (migration 079) via the shared Supabase browser
 * client, scoped by the signed-in account. Every table loads
 * independently: if one is missing (migration not applied yet) that
 * tab shows a banner and the rest of the hub keeps working.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CalendarDays,
  ClipboardList,
  FileText,
  Flame,
  Loader2,
  RefreshCw,
  Star,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  EMPTY_STUDIO_DATA,
  STUDIO_TABLES,
  type StudioData,
  type StudioMutations,
  type StudioTableKey,
} from './studio-types';
import { PaymentsTab, QuotationsTab } from './studio-quotations';
import {
  DatesTab,
  EventsTab,
  FollowupsTab,
  LeadsTab,
  ReviewsTab,
} from './studio-ops';
import { RoiDashboard } from './roi-dashboard';

type TabKey =
  | 'quotations'
  | 'payments'
  | 'dates'
  | 'followups'
  | 'leads'
  | 'reviews'
  | 'events'
  | 'roi';

const TABS: { key: TabKey; label: string; icon: typeof FileText }[] = [
  { key: 'quotations', label: 'Quotations', icon: FileText },
  { key: 'payments', label: 'Payments', icon: Wallet },
  { key: 'dates', label: 'Dates', icon: CalendarDays },
  { key: 'followups', label: 'Follow-ups', icon: BellRing },
  { key: 'leads', label: 'Leads', icon: Flame },
  { key: 'reviews', label: 'Reviews', icon: Star },
  { key: 'events', label: 'Events', icon: ClipboardList },
  { key: 'roi', label: 'ROI', icon: TrendingUp },
];

/** Which table each tab depends on (ROI reads quotations + payments). */
const TAB_TABLE: Partial<Record<TabKey, StudioTableKey>> = {
  quotations: 'quotations',
  payments: 'payments',
  dates: 'dateHolds',
  followups: 'followups',
  leads: 'leadScores',
  reviews: 'reviews',
  events: 'eventTasks',
};

const TABLE_LABEL: Record<StudioTableKey, string> = {
  quotations: 'Quotations',
  payments: 'Payments',
  dateHolds: 'Dates',
  followups: 'Follow-ups',
  leadScores: 'Leads',
  reviews: 'Reviews',
  eventTasks: 'Events',
};

type TableErrors = Partial<Record<StudioTableKey, string>>;

export function StudioClient() {
  const { accountId, defaultCurrency, profileLoading } = useAuth();
  const [tab, setTab] = useState<TabKey>('quotations');
  const [data, setData] = useState<StudioData>(EMPTY_STUDIO_DATA);
  const [errors, setErrors] = useState<TableErrors>({});
  const [loadedAccount, setLoadedAccount] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadedForRef = useRef<string | null>(null);

  const fetchTable = useCallback(
    async (key: StudioTableKey, account: string) => {
      const supabase = createClient();
      const table = STUDIO_TABLES[key];
      // Prefer newest-first; if the table has no created_at column the
      // ordered query errors, so retry plain rather than failing the tab.
      let result = await supabase
        .from(table)
        .select('*')
        .eq('account_id', account)
        .order('created_at', { ascending: false })
        .limit(300);
      if (result.error) {
        const retry = await supabase
          .from(table)
          .select('*')
          .eq('account_id', account)
          .limit(300);
        if (!retry.error) result = retry;
      }
      if (result.error) {
        setErrors((prev) => ({ ...prev, [key]: result.error!.message }));
        return;
      }
      setErrors((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setData((prev) => ({ ...prev, [key]: result.data ?? [] }));
    },
    []
  );

  const loadAll = useCallback(
    async (account: string) => {
      await Promise.all(
        (Object.keys(STUDIO_TABLES) as StudioTableKey[]).map((key) =>
          fetchTable(key, account)
        )
      );
    },
    [fetchTable]
  );

  useEffect(() => {
    if (!accountId) return;
    if (loadedForRef.current === accountId) return;
    loadedForRef.current = accountId;
    loadAll(accountId).finally(() => setLoadedAccount(accountId));
  }, [accountId, loadAll]);

  const loading =
    profileLoading || (!!accountId && loadedAccount !== accountId);

  const refresh = async () => {
    if (!accountId || refreshing) return;
    setRefreshing(true);
    await loadAll(accountId);
    setRefreshing(false);
  };

  const mutations: StudioMutations = useMemo(
    () => ({
      insert: async (key, payload) => {
        if (!accountId) {
          toast.error('Your account is still loading — try again in a moment');
          return null;
        }
        const supabase = createClient();
        const { data: row, error } = await supabase
          .from(STUDIO_TABLES[key])
          .insert({ ...payload, account_id: accountId })
          .select('*')
          .single();
        if (error) {
          toast.error(`Could not save: ${error.message}`);
          return null;
        }
        await fetchTable(key, accountId);
        return (row ?? {}) as Record<string, unknown>;
      },
      update: async (key, id, patch) => {
        if (!accountId) {
          toast.error('Your account is still loading — try again in a moment');
          return false;
        }
        const supabase = createClient();
        const { error } = await supabase
          .from(STUDIO_TABLES[key])
          .update(patch)
          .eq('id', id)
          .eq('account_id', accountId);
        if (error) {
          toast.error(`Could not update: ${error.message}`);
          return false;
        }
        await fetchTable(key, accountId);
        return true;
      },
    }),
    [accountId, fetchTable]
  );

  const counts: Record<TabKey, number | null> = {
    quotations: data.quotations.length,
    payments: data.payments.filter(
      (p) => (p.status ?? '').toLowerCase() !== 'paid'
    ).length,
    dates: data.dateHolds.length,
    followups: data.followups.filter(
      (f) => (f.status ?? '').toLowerCase() !== 'done'
    ).length,
    leads: data.leadScores.length,
    reviews: data.reviews.length,
    events: data.eventTasks.filter(
      (t) => (t.status ?? '').toLowerCase() !== 'done'
    ).length,
    roi: null,
  };

  const failedTables = (Object.keys(errors) as StudioTableKey[]).filter(
    (key) => errors[key]
  );
  const activeTable = TAB_TABLE[tab];
  const activeError = activeTable ? errors[activeTable] : undefined;

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-foreground text-2xl font-bold">Studio</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Quotations, payments, dates and follow-ups for every event.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Refresh studio data"
          disabled={refreshing || loading}
          onClick={refresh}
        >
          <RefreshCw aria-hidden className={cn(refreshing && 'animate-spin')} />
        </Button>
      </div>

      {/* Sticky, thumb-scrollable tab bar (shell scrolls the page). */}
      <div className="bg-background/95 sticky -top-4 z-10 -mx-4 mt-4 px-4 py-2 backdrop-blur sm:-top-6 sm:-mx-6 sm:px-6">
        <div
          role="tablist"
          aria-label="Studio sections"
          className="-mx-1 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-1 pb-1 [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            const count = counts[key];
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(key)}
                className={cn(
                  'flex min-h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon aria-hidden className="size-4" />
                {label}
                {count ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px text-[11px] font-bold',
                      active
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {failedTables.length && !loading ? (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>
            {failedTables.length === Object.keys(STUDIO_TABLES).length
              ? 'Studio tables are not available yet — they appear once the database update (migration 079) is applied.'
              : `Some sections could not load: ${failedTables
                  .map((key) => TABLE_LABEL[key])
                  .join(', ')}. The rest of the studio still works.`}
          </p>
        </div>
      ) : null}

      <div className="mt-4 pb-2">
        {loading ? (
          <div className="space-y-3" aria-label="Loading studio">
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 aria-hidden className="size-4 animate-spin" />
              Loading your studio…
            </div>
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="skeleton border-border bg-card h-24 rounded-2xl border"
              />
            ))}
          </div>
        ) : !accountId ? (
          <div className="border-border text-muted-foreground rounded-2xl border border-dashed px-4 py-10 text-center text-sm">
            Your account could not be loaded, so the studio cannot open yet.
            Refresh the page or sign in again.
          </div>
        ) : (
          <>
            {activeError ? (
              <p className="bg-destructive/10 text-destructive mb-3 rounded-xl px-3 py-2.5 text-sm">
                This section could not load ({activeError}). It will work once
                its table is available.
              </p>
            ) : null}
            {tab === 'quotations' ? (
              <QuotationsTab
                quotations={data.quotations}
                mutations={mutations}
                defaultCurrency={defaultCurrency}
              />
            ) : tab === 'payments' ? (
              <PaymentsTab
                payments={data.payments}
                quotations={data.quotations}
                mutations={mutations}
                defaultCurrency={defaultCurrency}
              />
            ) : tab === 'dates' ? (
              <DatesTab
                dateHolds={data.dateHolds}
                quotations={data.quotations}
                mutations={mutations}
              />
            ) : tab === 'followups' ? (
              <FollowupsTab followups={data.followups} mutations={mutations} />
            ) : tab === 'leads' ? (
              <LeadsTab leadScores={data.leadScores} />
            ) : tab === 'reviews' ? (
              <ReviewsTab reviews={data.reviews} mutations={mutations} />
            ) : tab === 'events' ? (
              <EventsTab
                eventTasks={data.eventTasks}
                mutations={mutations}
                defaultCurrency={defaultCurrency}
              />
            ) : (
<RoiDashboard defaultCurrency={defaultCurrency} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
