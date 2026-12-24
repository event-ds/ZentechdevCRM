'use client';

import { useEffect, useState } from 'react';
import { PLAN_MATRIX, PLAN_TIER_SUMMARIES } from '@/lib/plan-matrix';
import { Button } from '@/components/ui/button';

type PlanState = {
  account_name: string;
  plan_tier: number;
  setup_pending: boolean;
  migration_pending: boolean;
  warning?: string;
};

/**
 * ZenDev-only plan switch for THIS account (no account list).
 * Switching needs the owner's mobile + plan-switch password,
 * verified server-side — team members cannot switch.
 */
export function PlanMatrixSection() {
  const [state, setState] = useState<PlanState | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [setupPw, setSetupPw] = useState('');
  const [setupPw2, setSetupPw2] = useState('');
  const [setupHash, setSetupHash] = useState('');
  const [loadState, setLoadState] = useState<'loading' | 'ok' | 'error'>(
    'loading',
  );

  useEffect(() => {
    fetch('/api/zendev/plan')
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok) throw new Error(d?.error ?? `Load failed (${r.status})`);
        return d;
      })
      .then((d) => {
        setState(d);
        setLoadState('ok');
      })
      .catch((e) => {
        setLoadState('error');
        setMsg(e instanceof Error ? e.message : 'Could not load plan');
      });
  }, []);

  async function switchPlan() {
    if (!state || target === null || target === state.plan_tier) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/zendev/plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ plan_tier: target, mobile, password }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMsg(d?.error ?? 'Switch failed');
        return;
      }
      setState({ ...state, plan_tier: target });
      setTarget(null);
      setPassword('');
      setMsg(
        `${state.account_name}: Plan ${d.from_tier ?? state.plan_tier} → Plan ${target} ✓${d.audit_logged ? ' (audit logged)' : ''}`,
      );
    } catch {
      setMsg('Switch failed');
    } finally {
      setBusy(false);
    }
  }

  // One-time setup: hash the owner password IN THE BROWSER. The
  // password never leaves this device; only the digest is shown,
  // to be committed in code (src/lib/zendev/plan-switch.ts).
  async function generateSetupHash() {
    if (setupPw.length < 10) { setMsg('Use a long password (10+ characters).'); return; }
    if (setupPw !== setupPw2) { setMsg('Passwords do not match.'); return; }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(setupPw));
    setSetupHash(Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''));
    setSetupPw(''); setSetupPw2('');
    setMsg('Hash ready below. Send only this hash to Jerry to add in code — never send the password.');
  }

  const switchDisabled =
    busy ||
    !state ||
    state.setup_pending ||
    state.migration_pending ||
    target === null ||
    target === state.plan_tier ||
    mobile.trim() === '' ||
    password === '';

  return (
    <section className="mt-7">
      <h2 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.09em] uppercase">
        This account&apos;s plan — switch Plan 1 / 2 / 3 (owner only)
      </h2>
      <div className="border-border bg-card mt-2 overflow-x-auto rounded-2xl border p-4">
        <p className="text-muted-foreground mb-3 text-sm">
          Plan 1 basic capture · Plan 2 booking + qualification + follow-up
          lite · Plan 3 money/ops Studio OS. Only the owner can switch —
          enter owner mobile + password below.
        </p>
        {loadState === 'loading' && <p className="mb-3 text-sm">Loading…</p>}
        {state?.warning && (
          <p className="mb-3 text-sm text-amber-600">{state.warning}</p>
        )}
        {state?.setup_pending && (
          <div className="mb-3 space-y-2">
            <p className="text-sm text-amber-600">
              Setup pending (one time): create your owner plan-switch
              password here. It is hashed on this device only — the
              password is never sent anywhere.
            </p>
            <input value={setupPw} onChange={(e) => setSetupPw(e.target.value)} placeholder="New owner password (long)" type="password" autoComplete="new-password" className="border-border bg-background h-10 w-full rounded-xl border px-3 text-sm" />
            <input value={setupPw2} onChange={(e) => setSetupPw2(e.target.value)} placeholder="Repeat password" type="password" autoComplete="new-password" className="border-border bg-background h-10 w-full rounded-xl border px-3 text-sm" />
            <Button size="sm" variant="outline" onClick={generateSetupHash}>Generate hash for Jerry</Button>
            {setupHash && <p className="text-xs break-all select-all">{setupHash}</p>}
          </div>
        )}
        {state && (
          <>
            <p className="mb-3 text-sm">
              <span className="font-medium">{state.account_name}</span>
              {' — current: '}
              <span className="font-semibold">Plan {state.plan_tier}</span>
            </p>
            <div className="mb-3 flex flex-wrap gap-2">
              {[1, 2, 3].map((t) => (
                <Button
                  key={t}
                  size="sm"
                  variant={
                    state.plan_tier === t
                      ? 'default'
                      : target === t
                        ? 'destructive'
                        : 'outline'
                  }
                  disabled={state.plan_tier === t || busy}
                  onClick={() => setTarget(t)}
                >
                  {`Plan ${t}${state.plan_tier === t ? ' ✓' : ''}`}
                </Button>
              ))}
            </div>
            {target !== null && target !== state.plan_tier && (
              <div className="mb-3 space-y-2">
                <p className="text-sm">
                  Switch to Plan {target}? Owner verification:
                </p>
                <input
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="Owner mobile number"
                  inputMode="tel"
                  autoComplete="off"
                  className="border-border bg-background h-10 w-full rounded-xl border px-3 text-sm"
                />
                <input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Owner plan-switch password"
                  type="password"
                  autoComplete="off"
                  className="border-border bg-background h-10 w-full rounded-xl border px-3 text-sm"
                />
                <Button size="sm" disabled={switchDisabled} onClick={switchPlan}>
                  {busy ? 'Switching…' : `Switch to Plan ${target}`}
                </Button>
              </div>
            )}
          </>
        )}
        {msg && <p className="mb-3 text-sm">{msg}</p>}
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
