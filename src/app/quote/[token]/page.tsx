import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';

import {
  formatDate,
  formatMoney,
  getQuotationByToken,
  respondToQuotation,
  safeDecodeToken,
} from '@/lib/plan3/public';

/**
 * /quote/[token] — public quotation link (Plan 3).
 *
 * No login: the unguessable public_token is the credential. Server
 * component fetches via service role (src/lib/plan3/public.ts),
 * stamps viewed_at / status=viewed on first view of a sent quote,
 * and renders items, totals and terms. Accept / Decline are server
 * actions; accepting also creates a date hold when event_date is set.
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Quotation',
  robots: { index: false, follow: false },
};

function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center px-6 text-center">
      <h1 className="text-xl font-semibold">Quotation not found</h1>
      <p className="text-muted-foreground mt-2 text-sm">
        This link may have expired or been replaced. Please ask the sender
        for a fresh quotation link.
      </p>
    </main>
  );
}

export default async function QuotePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const quote = await getQuotationByToken(safeDecodeToken(token));
  if (!quote) return <NotFound />;

  const decidable =
    !quote.expired && ['sent', 'viewed'].includes(quote.status);

  async function accept() {
    'use server';
    await respondToQuotation(safeDecodeToken(token), 'accepted');
    revalidatePath(`/quote/${token}`);
  }

  async function decline() {
    'use server';
    await respondToQuotation(safeDecodeToken(token), 'declined');
    revalidatePath(`/quote/${token}`);
  }

  const statusBanner =
    quote.status === 'accepted' ? (
      <p className="rounded-lg bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">
        Accepted{quote.acceptedAt ? ` on ${formatDate(quote.acceptedAt)}` : ''}.
        {quote.eventDate
          ? ` Your date (${formatDate(quote.eventDate)}) has been held for you.`
          : ''}{' '}
        We will be in touch with the next steps.
      </p>
    ) : quote.status === 'declined' ? (
      <p className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400">
        This quotation was declined
        {quote.declinedAt ? ` on ${formatDate(quote.declinedAt)}` : ''}. If
        that was a mistake, please contact us and we will re-issue it.
      </p>
    ) : quote.expired ? (
      <p className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
        This quotation has expired. Please contact us for an updated quote.
      </p>
    ) : null;

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6">
      <header>
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Quotation
        </p>
        <h1 className="mt-1 text-2xl font-semibold">{quote.title}</h1>
        <dl className="text-muted-foreground mt-3 space-y-1 text-sm">
          {quote.clientName ? (
            <div>
              <dt className="inline font-medium">Prepared for: </dt>
              <dd className="inline">{quote.clientName}</dd>
            </div>
          ) : null}
          {quote.eventDate ? (
            <div>
              <dt className="inline font-medium">Event date: </dt>
              <dd className="inline">{formatDate(quote.eventDate)}</dd>
            </div>
          ) : null}
          {quote.eventLocation ? (
            <div>
              <dt className="inline font-medium">Venue: </dt>
              <dd className="inline">{quote.eventLocation}</dd>
            </div>
          ) : null}
          {quote.validUntil && decidable ? (
            <div>
              <dt className="inline font-medium">Valid until: </dt>
              <dd className="inline">{formatDate(quote.validUntil)}</dd>
            </div>
          ) : null}
        </dl>
      </header>

      {statusBanner ? <div className="mt-6">{statusBanner}</div> : null}

      {quote.notes ? (
        <p className="mt-6 text-sm whitespace-pre-line">{quote.notes}</p>
      ) : null}

      <section className="border-border mt-8 overflow-hidden rounded-xl border">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/50 text-left">
              <th className="px-4 py-3 font-medium">Item</th>
              <th className="px-4 py-3 text-right font-medium">Qty</th>
              <th className="px-4 py-3 text-right font-medium">Rate</th>
              <th className="px-4 py-3 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.length === 0 ? (
              <tr>
                <td className="text-muted-foreground px-4 py-4" colSpan={4}>
                  No line items on this quotation.
                </td>
              </tr>
            ) : (
              quote.items.map((item, i) => (
                <tr key={i} className="border-border border-t">
                  <td className="px-4 py-3">
                    {item.name}
                    {item.detail ? (
                      <span className="text-muted-foreground block text-xs">
                        {item.detail}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right">{item.qty ?? '—'}</td>
                  <td className="px-4 py-3 text-right">
                    {formatMoney(item.unitPrice, quote.currency)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {formatMoney(item.amount, quote.currency)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <dl className="border-border space-y-1 border-t px-4 py-4 text-sm">
          {quote.subtotal !== null ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd>{formatMoney(quote.subtotal, quote.currency)}</dd>
            </div>
          ) : null}
          {quote.discount ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Discount</dt>
              <dd>−{formatMoney(quote.discount, quote.currency)}</dd>
            </div>
          ) : null}
          {quote.tax ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Tax</dt>
              <dd>{formatMoney(quote.tax, quote.currency)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(quote.total, quote.currency)}</dd>
          </div>
        </dl>
      </section>

      {quote.terms ? (
        <section className="mt-8">
          <h2 className="text-sm font-semibold">Terms</h2>
          <p className="text-muted-foreground mt-2 text-sm whitespace-pre-line">
            {quote.terms}
          </p>
        </section>
      ) : null}

      {decidable ? (
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <form action={accept} className="flex-1">
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              Accept quotation
            </button>
          </form>
          <form action={decline} className="flex-1">
            <button
              type="submit"
              className="border-border hover:bg-muted w-full rounded-lg border px-4 py-3 text-sm font-semibold transition"
            >
              Decline
            </button>
          </form>
        </div>
      ) : null}
    </main>
  );
}
