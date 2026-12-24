'use client';

/**
 * Plan 3 ROI dashboard — full funnel by lead source.
 *
 * Self-loading: contacts + plan3_quotations + plan3_payments +
 * plan3_ad_spend (migration 082), scoped to the signed-in account,
 * plus best-effort plan3_lead_scores / deals stage names for the
 * qualified/call signals. Every table loads independently — a
 * missing table (migration not applied yet) shows a banner and the
 * rest of the dashboard keeps working with what it has.
 *
 * All maths lives in src/lib/plan3/roi.ts (pure, tested). Drop this
 * into the Studio ROI tab or the Ads page:
 *   <RoiDashboard />                    // account from useAuth
 *   <RoiDashboard accountId={id} />     // explicit account
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IndianRupee,
  Loader2,
  Plus,
  RefreshCw,
  TrendingUp,
  TriangleAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import {
  buildRoiReport,
  resolveDateRange,
  ROI_SOURCES,
  SOURCE_LABELS,
  type RoiAdSpend,
  type RoiContact,
  type RoiPayment,
  type RoiQuotation,
  type RoiRangePreset,
  type RoiSource,
  type RoiSourceRow,
} from '@/lib/plan3/roi';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { fmtDate, money } from './studio-types';
import { EmptyState, Field, selectCls } from './studio-ui';

const PRESETS: { key: RoiRangePreset; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: 'custom', label: 'Custom' },
];

const SOURCE_BAR: Record<RoiSource, string> = {
  whatsapp: 'bg-emerald-500',
  instagram: 'bg-pink-500',
  meta_ads: 'bg-sky-500',
  website: 'bg-violet-500',
  other: 'bg-zinc-400',
};

interface RoiData {
  contacts: RoiContact[];
  quotations: RoiQuotation[];
  payments: RoiPayment[];
  adSpend: RoiAdSpend[];
}

const EMPTY: RoiData = {
  contacts: [],
  quotations: [],
  payments: [],
  adSpend: [],
};

function pctText(v: number | null): string {
  return v === null ? '—' : `${v}%`;
}

export function RoiDashboard({
  accountId: accountIdProp,
  defaultCurrency: currencyProp,
  className,
}: {
  accountId?: string | null;
  defaultCurrency?: string;
  className?: string;
}) {
  const auth = useAuth();
  const accountId = accountIdProp ?? auth.accountId;
  const currency = currencyProp ?? auth.defaultCurrency;

  const [preset, setPreset] = useState<RoiRangePreset>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState<RoiData>(EMPTY);
  const [notices, setNotices] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const loadSeq = useRef(0);
  const loadedForRef = useRef<string | null>(null);

  const range = useMemo(
    () =>
      resolveDateRange(preset, new Date(), {
        start: customStart,
        end: customEnd,
      }),
    [preset, customStart, customEnd]
  );

  const load = useCallback(async (account: string) => {
    const seq = ++loadSeq.current;
    const supabase = createClient();
    const notes: string[] = [];
    const next: RoiData = { ...EMPTY };

    // Contacts: prefer the 082 source columns; fall back gracefully
    // if the migration has not been applied yet.
    const contactSelects = [
      'id, source, source_detail, referral_source, created_at',
      'id, referral_source, created_at',
      'id, created_at',
    ];
    let contactsLoaded = false;
    for (const cols of contactSelects) {
      const res = await supabase
        .from('contacts')
        .select(cols)
        .eq('account_id', account)
        .order('created_at', { ascending: false })
        .limit(5000);
      if (!res.error) {
        next.contacts = (res.data ?? []) as unknown as RoiContact[];
        contactsLoaded = true;
        if (cols !== contactSelects[0]) {
          notes.push(
            'Lead source tagging is not live yet (migration 082) — sources are inferred from ad referrals only.'
          );
        }
        break;
      }
    }
    if (!contactsLoaded) notes.push('Contacts could not be loaded.');

    const [quotesRes, paymentsRes, spendRes, scoresRes, dealsRes] =
      await Promise.all([
        supabase
          .from('plan3_quotations')
          .select('id, contact_id, status, total, created_at')
          .eq('account_id', account)
          .limit(5000),
        supabase
          .from('plan3_payments')
          .select('id, quotation_id, amount, status, paid_at, created_at')
          .eq('account_id', account)
          .limit(5000),
        supabase
          .from('plan3_ad_spend')
          .select('id, source, amount, period_start, period_end, campaign_name')
          .eq('account_id', account)
          .order('period_start', { ascending: false })
          .limit(1000),
        // Best-effort funnel signals; absence is not an error.
        supabase
          .from('plan3_lead_scores')
          .select('contact_id, score, band')
          .eq('account_id', account)
          .limit(5000),
        supabase
          .from('deals')
          .select('contact_id, status, stage:pipeline_stages(name)')
          .eq('account_id', account)
          .limit(5000),
      ]);

    if (quotesRes.error) {
      notes.push('Quotations are not available yet (migration 079).');
    } else {
      next.quotations = (quotesRes.data ?? []) as RoiQuotation[];
    }
    if (paymentsRes.error) {
      notes.push('Payments are not available yet (migration 079).');
    } else {
      next.payments = (paymentsRes.data ?? []) as RoiPayment[];
    }
    if (spendRes.error) {
      notes.push(
        'Ad spend ledger is not live yet (migration 082) — CPL and ROAS will appear once it is applied and spend is logged.'
      );
    } else {
      next.adSpend = (spendRes.data ?? []) as RoiAdSpend[];
    }

    // Merge qualified/call signals onto contacts (score/band from
    // lead scores, stage text from the pipeline).
    if (!scoresRes.error || !dealsRes.error) {
      const byId = new Map(next.contacts.map((c) => [c.id, { ...c }]));
      if (!scoresRes.error) {
        for (const row of scoresRes.data ?? []) {
          const c = row.contact_id ? byId.get(row.contact_id) : undefined;
          if (c) {
            c.score = row.score;
            c.band = row.band;
          }
        }
      }
      if (!dealsRes.error) {
        for (const row of dealsRes.data ?? []) {
          const c = row.contact_id ? byId.get(row.contact_id) : undefined;
          if (!c) continue;
          const stage = row.stage as
            { name?: string } | { name?: string }[] | null;
          const name = Array.isArray(stage) ? stage[0]?.name : stage?.name;
          if (name) c.deal_stage = name;
        }
      }
      next.contacts = [...byId.values()];
    }

    if (seq !== loadSeq.current) return null;
    return { data: next, notices: notes };
  }, []);

  const applyResult = useCallback(
    (result: { data: RoiData; notices: string[] } | null) => {
      if (!result) return;
      setData(result.data);
      setNotices(result.notices);
    },
    []
  );

  const refresh = useCallback(() => {
    if (!accountId) return;
    setRefreshing(true);
    void load(accountId)
      .then(applyResult)
      .finally(() => {
        setRefreshing(false);
        setLoadedFor(accountId);
      });
  }, [accountId, load, applyResult]);

  useEffect(() => {
    if (!accountId || loadedForRef.current === accountId) return;
    loadedForRef.current = accountId;
    load(accountId)
      .then(applyResult)
      .finally(() => setLoadedFor(accountId));
  }, [accountId, load, applyResult]);

  const report = useMemo(
    () =>
      buildRoiReport({
        contacts: data.contacts,
        quotations: data.quotations,
        payments: data.payments,
        adSpend: data.adSpend,
        range,
      }),
    [data, range]
  );
  const t = report.totals;
  const maxEnquiries = Math.max(1, ...report.rows.map((r) => r.enquiries));
  const isLoading = accountId !== null && loadedFor !== accountId;

  return (
    <div className={cn('min-w-0 space-y-4', className)}>
      {/* Date filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="border-border bg-card flex rounded-full border p-1"
          role="tablist"
          aria-label="Date range"
        >
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={preset === p.key}
              onClick={() => setPreset(p.key)}
              className={cn(
                'rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
                preset === p.key
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <span className="text-muted-foreground text-xs">
          {fmtDate(range.startKey)} – {fmtDate(range.endKey)}
          {range.fallback ? ' (pick both dates)' : ''}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={!accountId || refreshing}
          onClick={refresh}
        >
          <RefreshCw aria-hidden className={cn(refreshing && 'animate-spin')} />
          Refresh
        </Button>
      </div>

      {preset === 'custom' ? (
        <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
          <Field label="From">
            <Input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
            />
          </Field>
          <Field label="To">
            <Input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
            />
          </Field>
        </div>
      ) : null}

      {notices.map((note) => (
        <div
          key={note}
          className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>{note}</p>
        </div>
      ))}

      {isLoading ? (
        <div className="text-muted-foreground flex items-center justify-center gap-2 py-14 text-sm">
          <Loader2 aria-hidden className="size-5 animate-spin" />
          Loading ROI…
        </div>
      ) : !accountId ? (
        <EmptyState
          title="No account selected"
          hint="Sign in to an account to see its ROI funnel."
        />
      ) : t.enquiries === 0 && t.revenueQuoted === 0 && t.adSpend === 0 ? (
        <EmptyState
          title="Nothing to measure in this range"
          hint="Enquiries, quotations, payments and ad spend in the selected dates will build the funnel here. Try a wider range."
        />
      ) : (
        <>
          {/* KPI cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            <Kpi
              icon={Users}
              label="Enquiries"
              value={String(t.enquiries)}
              sub={`${t.qualified} qualified · ${t.calls} calls`}
            />
            <Kpi
              icon={TrendingUp}
              label="Conversion"
              value={pctText(t.conversionPct)}
              sub={`${t.paid} paid of ${t.enquiries} enquiries`}
            />
            <Kpi
              icon={Wallet}
              label="Collected"
              value={money(t.revenueCollected, currency)}
              sub={`${money(t.revenueQuoted, currency)} quoted`}
            />
            <Kpi
              icon={IndianRupee}
              label="Cost per lead"
              value={t.cpl === null ? '—' : money(t.cpl, currency)}
              sub={
                t.hasSpend
                  ? `${money(t.adSpend, currency)} spend · ROAS ${
                      t.roas === null ? '—' : `${t.roas}x`
                    }`
                  : 'No ad spend logged'
              }
            />
          </div>

          {/* Overall funnel bars */}
          <section className="border-border bg-card rounded-2xl border p-4">
            <h3 className="text-foreground text-sm font-semibold">
              Funnel — all sources
            </h3>
            <div className="mt-3 space-y-2.5">
              {report.funnel.map((step) => (
                <div key={step.stage} className="flex items-center gap-3">
                  <span className="text-muted-foreground w-24 shrink-0 text-xs font-medium sm:w-28 sm:text-sm">
                    {step.label}
                  </span>
                  <div className="bg-muted h-6 min-w-0 flex-1 overflow-hidden rounded-lg">
                    <div
                      className="bg-primary/80 h-full rounded-lg transition-all"
                      style={{
                        width: `${Math.max(
                          step.count > 0 ? 4 : 0,
                          step.pctOfEnquiries ?? 0
                        )}%`,
                      }}
                    />
                  </div>
                  <span className="text-foreground w-16 shrink-0 text-right text-sm font-semibold tabular-nums">
                    {step.count}
                    <span className="text-muted-foreground ml-1 text-xs font-normal">
                      {pctText(step.pctOfEnquiries)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <p className="text-muted-foreground mt-3 text-xs">
              Cohort = enquiries created in the range; a sent quote counts as
              qualified + call. Qualified also counts lead score 40+ / warm /
              hot and pipeline stage.
            </p>
          </section>

          {/* Per-source: cards on mobile, table on sm+ */}
          <div className="space-y-2 sm:hidden">
            {report.rows.map((row) => (
              <SourceCard
                key={row.source}
                row={row}
                currency={currency}
                maxEnquiries={maxEnquiries}
              />
            ))}
          </div>
          <section className="border-border bg-card hidden overflow-x-auto rounded-2xl border sm:block">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-border text-muted-foreground border-b text-left text-xs tracking-wide uppercase">
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-3 py-3 text-right font-medium">Enq.</th>
                  <th className="px-3 py-3 text-right font-medium">Qual.</th>
                  <th className="px-3 py-3 text-right font-medium">Calls</th>
                  <th className="px-3 py-3 text-right font-medium">Quotes</th>
                  <th className="px-3 py-3 text-right font-medium">Paid</th>
                  <th className="px-3 py-3 text-right font-medium">Conv.</th>
                  <th className="px-3 py-3 text-right font-medium">Spend</th>
                  <th className="px-3 py-3 text-right font-medium">CPL</th>
                  <th className="px-3 py-3 text-right font-medium">Quoted</th>
                  <th className="px-4 py-3 text-right font-medium">
                    Collected
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr
                    key={row.source}
                    className="border-border/60 border-b last:border-0"
                  >
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2 font-medium">
                        <span
                          aria-hidden
                          className={cn(
                            'size-2.5 shrink-0 rounded-full',
                            SOURCE_BAR[row.source]
                          )}
                        />
                        {row.label}
                      </span>
                      <span className="bg-muted mt-1.5 block h-1.5 w-28 overflow-hidden rounded-full">
                        <span
                          className={cn('block h-full', SOURCE_BAR[row.source])}
                          style={{
                            width: `${(row.enquiries / maxEnquiries) * 100}%`,
                          }}
                        />
                      </span>
                    </td>
                    <NumCell v={row.enquiries} />
                    <NumCell v={row.qualified} />
                    <NumCell v={row.calls} />
                    <NumCell v={row.quotes} />
                    <NumCell v={row.paid} strong />
                    <td className="px-3 py-3 text-right tabular-nums">
                      {pctText(row.conversionPct)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {row.hasSpend ? money(row.adSpend, currency) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {row.cpl === null ? '—' : money(row.cpl, currency)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {money(row.revenueQuoted, currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {money(row.revenueCollected, currency)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-muted/40 font-semibold">
                  <td className="px-4 py-3">All sources</td>
                  <NumCell v={t.enquiries} strong />
                  <NumCell v={t.qualified} strong />
                  <NumCell v={t.calls} strong />
                  <NumCell v={t.quotes} strong />
                  <NumCell v={t.paid} strong />
                  <td className="px-3 py-3 text-right tabular-nums">
                    {pctText(t.conversionPct)}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {t.hasSpend ? money(t.adSpend, currency) : '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {t.cpl === null ? '—' : money(t.cpl, currency)}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {money(t.revenueQuoted, currency)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {money(t.revenueCollected, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          {report.details.length > 0 ? (
            <section className="border-border bg-card rounded-2xl border p-4">
              <h3 className="text-foreground text-sm font-semibold">
                Top campaigns / details
              </h3>
              <ul className="mt-2 space-y-1.5">
                {report.details.map((d) => (
                  <li
                    key={`${d.source}-${d.detail}`}
                    className="flex items-center gap-2 text-sm"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'size-2.5 shrink-0 rounded-full',
                        SOURCE_BAR[d.source]
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{d.detail}</span>
                    <span className="text-muted-foreground text-xs">
                      {SOURCE_LABELS[d.source]}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {d.enquiries}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {accountId ? (
        <LogAdSpend
          accountId={accountId}
          currency={currency}
          onLogged={refresh}
        />
      ) : null}
    </div>
  );
}

export default RoiDashboard;

function Kpi({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="border-border bg-card min-w-0 rounded-2xl border px-3 py-3 sm:px-4">
      <p className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase">
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </p>
      <p className="text-foreground mt-1 truncate text-xl font-bold tabular-nums sm:text-2xl">
        {value}
      </p>
      <p className="text-muted-foreground mt-0.5 truncate text-xs">{sub}</p>
    </div>
  );
}

function NumCell({ v, strong }: { v: number; strong?: boolean }) {
  return (
    <td
      className={cn(
        'px-3 py-3 text-right tabular-nums',
        strong && 'font-semibold'
      )}
    >
      {v}
    </td>
  );
}

function SourceCard({
  row,
  currency,
  maxEnquiries,
}: {
  row: RoiSourceRow;
  currency: string;
  maxEnquiries: number;
}) {
  const steps: [string, number][] = [
    ['Enq.', row.enquiries],
    ['Qual.', row.qualified],
    ['Calls', row.calls],
    ['Quotes', row.quotes],
    ['Accept', row.accepted],
    ['Paid', row.paid],
  ];
  return (
    <section className="border-border bg-card rounded-2xl border p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 font-semibold">
          <span
            aria-hidden
            className={cn(
              'size-2.5 shrink-0 rounded-full',
              SOURCE_BAR[row.source]
            )}
          />
          <span className="truncate">{row.label}</span>
        </h3>
        <span className="text-muted-foreground shrink-0 text-xs">
          Conv.{' '}
          <span className="text-foreground font-semibold">
            {pctText(row.conversionPct)}
          </span>
        </span>
      </div>
      <div className="bg-muted mt-2 h-2 overflow-hidden rounded-full">
        <div
          className={cn('h-full rounded-full', SOURCE_BAR[row.source])}
          style={{ width: `${(row.enquiries / maxEnquiries) * 100}%` }}
        />
      </div>
      <dl className="mt-3 grid grid-cols-6 gap-1 text-center">
        {steps.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground truncate text-[10px] tracking-wide uppercase">
              {label}
            </dt>
            <dd className="text-foreground text-base font-bold tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <dl className="border-border/60 mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t pt-3 text-sm">
        <MoneyRow label="Quoted" value={money(row.revenueQuoted, currency)} />
        <MoneyRow
          label="Collected"
          value={money(row.revenueCollected, currency)}
          strong
        />
        <MoneyRow
          label="Ad spend"
          value={row.hasSpend ? money(row.adSpend, currency) : '—'}
        />
        <MoneyRow
          label="CPL"
          value={row.cpl === null ? '—' : money(row.cpl, currency)}
        />
      </dl>
    </section>
  );
}

function MoneyRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className={cn('tabular-nums', strong && 'font-semibold')}>{value}</dd>
    </div>
  );
}

/** Manual spend entry into plan3_ad_spend (082). */
function LogAdSpend({
  accountId,
  currency,
  onLogged,
}: {
  accountId: string;
  currency: string;
  onLogged: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<RoiSource>('meta_ads');
  const [amount, setAmount] = useState('');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [campaign, setCampaign] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('Enter the spend amount.');
      return;
    }
    if (!start || !end) {
      toast.error('Pick the spend period.');
      return;
    }
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.from('plan3_ad_spend').insert({
      account_id: accountId,
      source,
      amount: value,
      currency,
      period_start: start <= end ? start : end,
      period_end: start <= end ? end : start,
      campaign_name: campaign.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error(
        /plan3_ad_spend|schema cache|does not exist/i.test(error.message)
          ? 'Ad spend ledger is not live yet (migration 082).'
          : error.message
      );
      return;
    }
    toast.success('Ad spend logged.');
    setAmount('');
    setCampaign('');
    setOpen(false);
    onLogged();
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="w-full sm:w-auto"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden /> Log ad spend
      </Button>
    );
  }

  return (
    <section className="border-border bg-card rounded-2xl border p-4">
      <h3 className="text-foreground text-sm font-semibold">Log ad spend</h3>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Source">
          <select
            className={selectCls}
            value={source}
            onChange={(e) => setSource(e.target.value as RoiSource)}
          >
            {ROI_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Amount (${currency})`}>
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            placeholder="5000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Campaign (optional)" className="col-span-2 sm:col-span-1">
          <Input
            placeholder="Wedding Dates — Dec"
            value={campaign}
            onChange={(e) => setCampaign(e.target.value)}
          />
        </Field>
        <Field label="Period start">
          <Input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </Field>
        <Field label="Period end">
          <Input
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
      </div>
      <div className="mt-4 flex gap-2">
        <Button type="button" disabled={saving} onClick={() => void submit()}>
          {saving ? <Loader2 aria-hidden className="animate-spin" /> : null}
          Save spend
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={saving}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </section>
  );
}
