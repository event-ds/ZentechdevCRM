import type { Metadata } from 'next';

import {
  formatDate,
  formatMoney,
  getPortalByToken,
  safeDecodeToken,
  pickNum,
  pickStr,
  type Row,
} from '@/lib/plan3/public';

/**
 * /portal/[token] — client portal magic link (Plan 3), read-only.
 *
 * plan3_portal_links token -> quotation + plan3_payments +
 * plan3_tasks. No login, no mutations: the token is the credential
 * and only the linked quotation's data is shown.
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your event portal',
  robots: { index: false, follow: false },
};

function paymentStatus(p: Row): string {
  const s = (pickStr(p, ['status']) ?? '').toLowerCase();
  if (s) return s;
  return pickStr(p, ['paid_at']) ? 'paid' : 'pending';
}

function taskDone(t: Row): boolean {
  const s = (pickStr(t, ['status']) ?? '').toLowerCase();
  return (
    s === 'done' ||
    s === 'completed' ||
    Boolean(pickStr(t, ['completed_at', 'done_at']))
  );
}

export default async function PortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const portal = await getPortalByToken(safeDecodeToken(token));

  if (!portal) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center px-6 text-center">
        <h1 className="text-xl font-semibold">Portal link not found</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          This link may have expired or been revoked. Please ask us for a
          fresh portal link.
        </p>
      </main>
    );
  }

  const { quotation: quote, payments, tasks, paidTotal, balance } = portal;

  return (
    <main className="mx-auto w-full max-w-2xl overflow-x-hidden px-4 py-10 break-words sm:px-6">
      <header>
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Client portal
        </p>
        <h1 className="mt-1 text-2xl font-semibold">{quote.title}</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          {quote.clientName ? `${quote.clientName} · ` : ''}
          {quote.eventDate ? `Event ${formatDate(quote.eventDate)} · ` : ''}
          Quotation {quote.status}
        </p>
      </header>

      <section className="border-border mt-8 rounded-xl border px-4 py-4">
        <h2 className="text-sm font-semibold">Quotation summary</h2>
        {quote.items.length > 0 ? (
          <ul className="mt-3 space-y-2 text-sm">
            {quote.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-4">
                <span>
                  {item.name}
                  {item.qty ? (
                    <span className="text-muted-foreground"> × {item.qty}</span>
                  ) : null}
                </span>
                <span>{formatMoney(item.amount, quote.currency)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <dl className="border-border mt-4 space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(quote.total, quote.currency)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Paid so far</dt>
            <dd>{formatMoney(paidTotal, quote.currency)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Balance due</dt>
            <dd>{formatMoney(balance, quote.currency)}</dd>
          </div>
        </dl>
      </section>

      <section className="border-border mt-6 rounded-xl border px-4 py-4">
        <h2 className="text-sm font-semibold">Payments</h2>
        {payments.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            No payments recorded yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-3 text-sm">
            {payments.map((p, i) => {
              const status = paymentStatus(p);
              const due = pickStr(p, ['due_date', 'due_at']);
              const paidAt = pickStr(p, ['paid_at']);
              return (
                <li key={pickStr(p, ['id']) ?? i} className="flex justify-between gap-4">
                  <span>
                    {pickStr(p, ['label', 'name', 'title']) ?? 'Payment'}
                    <span className="text-muted-foreground block text-xs">
                      {status === 'paid' && paidAt
                        ? `Paid ${formatDate(paidAt)}`
                        : due
                          ? `Due ${formatDate(due)}`
                          : status}
                    </span>
                  </span>
                  <span className="text-right">
                    {formatMoney(
                      pickNum(p, ['amount', 'paid_amount']),
                      quote.currency
                    )}
                    {status !== 'paid' && (pickStr(p, ['payment_link', 'upi_link'])) ? (
                      <a href={pickStr(p, ['payment_link', 'upi_link'])!} className="mt-1 inline-block rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">Pay now</a>
                    ) : null}
                    <span
                      className={`block text-xs font-medium ${
                        status === 'paid'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {status}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="border-border mt-6 rounded-xl border px-4 py-4">
        <h2 className="text-sm font-semibold">Checklist</h2>
        {tasks.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            No tasks yet — we will add your event checklist here.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {tasks.map((t, i) => {
              const done = taskDone(t);
              const due = pickStr(t, ['due_date', 'due_at']);
              return (
                <li key={pickStr(t, ['id']) ?? i} className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                      done
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-border'
                    }`}
                  >
                    {done ? '✓' : ''}
                  </span>
                  <span className={done ? 'text-muted-foreground line-through' : ''}>
                    {pickStr(t, ['title', 'name', 'label']) ?? 'Task'}
                    {due ? (
                      <span className="text-muted-foreground block text-xs">
                        Due {formatDate(due)}
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {quote.terms ? (
        <section className="mt-8">
          <h2 className="text-sm font-semibold">Terms</h2>
          <p className="text-muted-foreground mt-2 text-sm whitespace-pre-line">
            {quote.terms}
          </p>
        </section>
      ) : null}
    </main>
  );
}
