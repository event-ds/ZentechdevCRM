'use client';

import { useEffect, useState } from 'react';
import { PLAN_MATRIX, PLAN_TIER_SUMMARIES } from '@/lib/plan-matrix';
import { Button } from '@/components/ui/button';

type AccountRow = { id: string; name: string; plan_tier: number };

/** ZenDev-only plan gating matrix + tier setter (no pricing). */
export function PlanMatrixSection() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    fetch('/api/zendev/plan')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setAccounts(d?.accounts ?? d ?? []))
      .catch(() => setAccounts([]));
  }, []);
  async function setTier(id: string, plan_tier: number) {
    const r = await fetch('/api/zendev/plan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account_id: id, plan_tier }),
    });
    setMsg(r.ok ? 'Plan updated' : 'Update failed');
    if (r.ok)
      setAccounts((a) =>
        a.map((x) => (x.id === id ? { ...x, plan_tier } : x)),
      );
  }
  return (
    <section className="mt-7">
      <h2 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.09em] uppercase">
        Plan gating (ZenDev only)
      </h2>
      <div className="border-border bg-card mt-2 overflow-x-auto rounded-2xl border p-4">
        <p className="text-muted-foreground mb-3 text-sm">
          Default Plan 1. Only ZenDev sets tier. Plan 1 basic capture · Plan 2
          booking + qualification + follow-up lite · Plan 3 money/ops Studio
          OS.
        </p>
        {accounts.length > 0 && (
          <div className="mb-4 space-y-2">
            {accounts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-32 flex-1 text-sm font-medium">
                  {a.name}
                </span>
                {[1, 2, 3].map((t) => (
                  <Button
                    key={t}
                    size="sm"
                    variant={a.plan_tier === t ? 'default' : 'outline'}
                    onClick={() => setTier(a.id, t)}
                  >
                    Plan {t}
                  </Button>
                ))}
              </div>
            ))}
            {msg && <p className="text-sm">{msg}</p>}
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
