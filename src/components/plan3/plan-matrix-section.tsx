'use client';

import { useEffect, useState } from 'react';
import { PLAN_MATRIX, PLAN_TIER_SUMMARIES } from '@/lib/plan-matrix';
import { Button } from '@/components/ui/button';

type AccountRow = { id: string; name: string; plan_tier: number };
type AuditRow = { id: string; account_id: string; from_tier: number; to_tier: number; created_at: string };

/** ZenDev-only plan gating matrix + tier setter (no pricing). */
export function PlanMatrixSection() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<{ id: string; tier: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    fetch('/api/zendev/plan')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { setAccounts(d?.accounts ?? d ?? []); setAudit(d?.audit ?? []); })
      .catch(() => setAccounts([]));
  }, []);
  async function setTier(id: string, plan_tier: number) {
    const acct = accounts.find((a) => a.id === id);
    if (!acct || acct.plan_tier === plan_tier) return;
    if (pending?.id !== id || pending.tier !== plan_tier) {
      setPending({ id, tier: plan_tier });
      setMsg(`Confirm: switch ${acct.name} from Plan ${acct.plan_tier} to Plan ${plan_tier}? Tap Plan ${plan_tier} again.`);
      return;
    }
    setBusy(id); setPending(null);
    try {
      const r = await fetch('/api/zendev/plan', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account_id: id, plan_tier }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(d?.error ?? 'Update failed'); return; }
      setAccounts((a) => a.map((x) => (x.id === id ? { ...x, plan_tier } : x)));
      setMsg(`${acct.name}: Plan ${d.from_tier ?? acct.plan_tier} → Plan ${plan_tier} ✓${d.audit_logged ? ' (audit logged)' : ''}`);
    } catch { setMsg('Update failed'); } finally { setBusy(null); }
  }
  const shown = accounts.filter((a) => a.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <section className="mt-7">
      <h2 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.09em] uppercase">
        Client plans — switch Plan 1 / 2 / 3 (ZenDev only)
      </h2>
      <div className="border-border bg-card mt-2 overflow-x-auto rounded-2xl border p-4">
        <p className="text-muted-foreground mb-3 text-sm">
          Default Plan 1. Only ZenDev sets tier. Plan 1 basic capture · Plan 2
          booking + qualification + follow-up lite · Plan 3 money/ops Studio
          OS.
        </p>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search client account…" className="border-border bg-background mb-3 h-10 w-full rounded-xl border px-3 text-sm" />
        {shown.length > 0 && (
          <div className="mb-4 space-y-2">
            {shown.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-32 flex-1 text-sm font-medium">
                  {a.name}
                </span>
                {[1, 2, 3].map((t) => (
                  <Button
                    key={t}
                    size="sm"
                    variant={a.plan_tier === t ? 'default' : pending?.id === a.id && pending.tier === t ? 'destructive' : 'outline'}
                    disabled={a.plan_tier === t || busy === a.id}
                    onClick={() => setTier(a.id, t)}
                  >
                    {busy === a.id && pending?.tier === t ? '…' : `Plan ${t}${a.plan_tier === t ? ' ✓' : ''}`}
                  </Button>
                ))}
              </div>
            ))}
            {msg && <p className="text-sm">{msg}</p>}
          </div>
        )}
        {audit.length > 0 && (
          <div className="mb-4">
            <p className="mb-1 text-xs font-semibold tracking-wide uppercase">Recent plan switches</p>
            {audit.slice(0, 8).map((r) => (
              <p key={r.id} className="text-muted-foreground text-xs">
                {accounts.find((a) => a.id === r.account_id)?.name ?? r.account_id.slice(0, 8)}: Plan {r.from_tier} → Plan {r.to_tier} · {new Date(r.created_at).toLocaleString()}
              </p>
            ))}
          </div>
        )}
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr>
              <th className="py-1 pr-2">Feature</th>
              {PLAN_TIER_SUMMARIES.map((s) => (
                <th key={s.tier} className="px-2 py-1 text-center">
                  {s.label ?? `Plan ${s.tier}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PLAN_MATRIX.map((row) => (
              <tr key={row.feature} className="border-border border-t">
                <td className="py-1.5 pr-2">{row.label}</td>
                <td className="px-2 text-center">{row.plan1 ? '✓' : '—'}</td>
                <td className="px-2 text-center">{row.plan2 ? '✓' : '—'}</td>
                <td className="px-2 text-center">{row.plan3 ? '✓' : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
