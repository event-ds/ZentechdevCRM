'use client';

/** Studio tabs: Quotations (builder + public link) and Payments. */

import { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  copyText,
  fmtDate,
  isPastDate,
  makePublicToken,
  money,
  num,
  quotationItems,
  portalUrl,
  quoteUrl,
  upiPayLink,
  type Payment,
  type Quotation,
  type QuotationItem,
  type StudioMutations,
} from './studio-types';
import {
  AddForm,
  CardRow,
  EmptyState,
  Field,
  StatusPill,
  SummaryChips,
  selectCls,
  textareaCls,
} from './studio-ui';

const CURRENCIES = ['INR', 'USD', 'EUR', 'AED', 'GBP'];

async function copyWithToast(text: string, label: string) {
  const ok = await copyText(text);
  if (ok) toast.success(`${label} copied`);
  else toast.error(`Could not copy ${label.toLowerCase()}`);
}

/* ------------------------------------------------------------------ */
/* Quotations                                                          */
/* ------------------------------------------------------------------ */

interface ItemDraft {
  name: string;
  qty: string;
  rate: string;
}

const blankItem = (): ItemDraft => ({ name: '', qty: '1', rate: '' });

export function QuotationsTab({
  quotations,
  mutations,
  defaultCurrency,
}: {
  quotations: Quotation[];
  mutations: StudioMutations;
  defaultCurrency: string;
}) {
  const { accountId } = useAuth();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [city, setCity] = useState('');
  const [guests, setGuests] = useState('');
  const [currency, setCurrency] = useState(
    CURRENCIES.includes(defaultCurrency) ? defaultCurrency : 'INR'
  );
  const [items, setItems] = useState<ItemDraft[]>([blankItem()]);
  const [discount, setDiscount] = useState('');
  const [taxPct, setTaxPct] = useState('');
  const [terms, setTerms] = useState('');

  const subtotal = useMemo(
    () => items.reduce((sum, i) => sum + num(i.qty) * num(i.rate), 0),
    [items]
  );
  const discountAmt = Math.min(num(discount), subtotal);
  const taxAmt = Math.round(((subtotal - discountAmt) * num(taxPct)) / 100);
  const total = subtotal - discountAmt + taxAmt;

  const resetForm = () => {
    setTitle('');
    setClientName('');
    setClientPhone('');
    setEventDate('');
    setCity('');
    setGuests('');
    setItems([blankItem()]);
    setDiscount('');
    setTaxPct('');
    setTerms('');
  };

  const saveDraft = async () => {
    const cleanItems: QuotationItem[] = items
      .filter((i) => i.name.trim())
      .map((i) => ({
        name: i.name.trim(),
        qty: num(i.qty) || 1,
        rate: num(i.rate),
      }));
    if (!clientName.trim()) {
      toast.error('Add the client name first');
      return;
    }
    if (!cleanItems.length) {
      toast.error('Add at least one item');
      return;
    }
    setSaving(true);
    const row = await mutations.insert('quotations', {
      title: title.trim() || `Quotation — ${clientName.trim()}`,
      client_name: clientName.trim(),
      client_phone: clientPhone.trim() || null,
      event_date: eventDate || null,
      city: city.trim() || null,
      guests: guests ? Math.round(num(guests)) : null,
      currency,
      items: cleanItems,
      subtotal,
      discount: discountAmt,
      tax: taxAmt,
      total,
      status: 'draft',
      public_token: makePublicToken(),
      terms: terms.trim() || null,
    });
    setSaving(false);
    if (row) {
      toast.success('Quotation saved as draft');
      resetForm();
      setOpen(false);
    }
  };

  const setStatus = async (q: Quotation, status: string) => {
    setBusyId(q.id);
    const ok = await mutations.update('quotations', q.id, { status });
    setBusyId(null);
    if (ok) toast.success(`Marked ${status}`);
  };


  const copyPortalLink = async (q: Quotation) => {
    if (!accountId) { toast.error('Account still loading'); return; }
    setBusyId(q.id);
    const supabase = createClient();
    const { data: existing } = await supabase.from('plan3_portal_links').select('token').eq('account_id', accountId).eq('quotation_id', q.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    let token = (existing as { token?: string } | null)?.token;
    if (!token) {
      const { data, error } = await supabase.from('plan3_portal_links').insert({ account_id: accountId, quotation_id: q.id, contact_id: q.contact_id ?? null }).select('token').single();
      if (error) { setBusyId(null); toast.error(`Portal link failed: ${error.message}`); return; }
      token = (data as { token: string }).token;
    }
    setBusyId(null);
    await copyWithToast(portalUrl(token), 'Client portal link');
  };

  const summary = useMemo(() => {
    const accepted = quotations.filter(
      (q) => (q.status ?? '').toLowerCase() === 'accepted'
    );
    return [
      { label: 'Quotations', value: String(quotations.length) },
      { label: 'Accepted', value: String(accepted.length) },
      {
        label: 'Accepted value',
        value: money(
          accepted.reduce((s, q) => s + num(q.total), 0),
          currency
        ),
      },
    ];
  }, [quotations, currency]);

  return (
    <div className="space-y-4">
      <SummaryChips chips={summary} />

      <AddForm
        open={open}
        onToggle={setOpen}
        addLabel="New quotation"
        title="New quotation"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Client name *">
            <Input
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="e.g. Priya Sharma"
              autoComplete="off"
            />
          </Field>
          <Field label="Client phone (WhatsApp)">
            <Input
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="+91 …"
              inputMode="tel"
              autoComplete="off"
            />
          </Field>
          <Field label="Title">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Wedding — full planning"
              autoComplete="off"
            />
          </Field>
          <Field label="Event date">
            <Input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
            />
          </Field>
          <Field label="City">
            <Input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Indore"
              autoComplete="off"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Guests">
              <Input
                type="number"
                min="0"
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
                placeholder="300"
                inputMode="numeric"
              />
            </Field>
            <Field label="Currency">
              <select
                className={selectCls}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div className="mt-4">
          <p className="text-muted-foreground mb-2 text-xs font-medium">
            Items
          </p>
          <div className="space-y-2">
            {items.map((item, idx) => (
              <div
                key={idx}
                className="grid grid-cols-[1fr_64px_96px_auto] items-end gap-2 max-sm:grid-cols-[1fr_56px_84px_auto]"
              >
                <Field label={idx === 0 ? 'Item' : ''}>
                  <Input
                    value={item.name}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, name: e.target.value } : p
                        )
                      )
                    }
                    placeholder="e.g. Stage decor"
                    autoComplete="off"
                  />
                </Field>
                <Field label={idx === 0 ? 'Qty' : ''}>
                  <Input
                    type="number"
                    min="0"
                    value={item.qty}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, qty: e.target.value } : p
                        )
                      )
                    }
                    inputMode="decimal"
                  />
                </Field>
                <Field label={idx === 0 ? 'Rate' : ''}>
                  <Input
                    type="number"
                    min="0"
                    value={item.rate}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, rate: e.target.value } : p
                        )
                      )
                    }
                    placeholder="0"
                    inputMode="decimal"
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove item ${idx + 1}`}
                  disabled={items.length === 1}
                  onClick={() =>
                    setItems((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => setItems((prev) => [...prev, blankItem()])}
          >
            <Plus aria-hidden /> Add item
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label={`Discount (${currency})`}>
            <Input
              type="number"
              min="0"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="0"
              inputMode="decimal"
            />
          </Field>
          <Field label="Tax (%)">
            <Input
              type="number"
              min="0"
              value={taxPct}
              onChange={(e) => setTaxPct(e.target.value)}
              placeholder="0"
              inputMode="decimal"
            />
          </Field>
        </div>

        <Field label="Terms (optional)" className="mt-3">
          <textarea
            className={textareaCls}
            rows={2}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            placeholder="e.g. 50% advance to confirm the date."
          />
        </Field>

        <dl className="bg-muted/60 mt-4 space-y-1 rounded-xl px-3 py-2.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd>{money(subtotal, currency)}</dd>
          </div>
          {discountAmt > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Discount</dt>
              <dd>− {money(discountAmt, currency)}</dd>
            </div>
          ) : null}
          {taxAmt > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Tax</dt>
              <dd>+ {money(taxAmt, currency)}</dd>
            </div>
          ) : null}
          <div className="border-border flex justify-between border-t pt-1 font-bold">
            <dt>Total</dt>
            <dd>{money(total, currency)}</dd>
          </div>
        </dl>

        <Button
          type="button"
          className="mt-4 w-full sm:w-auto"
          disabled={saving}
          onClick={saveDraft}
        >
          {saving ? 'Saving…' : 'Save draft'}
        </Button>
      </AddForm>

      {quotations.length === 0 ? (
        <EmptyState
          title="No quotations yet"
          hint="Create one above, then share its public link with the client."
        />
      ) : (
        <div className="space-y-3">
          {quotations.map((q) => {
            const status = (q.status ?? 'draft').toLowerCase();
            const qCurrency = q.currency || currency;
            const lineItems = quotationItems(q);
            const phoneDigits = (q.client_phone ?? '').replace(/\D/g, '');
            return (
              <CardRow key={q.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-semibold">
                      {q.title || q.client_name || 'Quotation'}
                    </p>
                    <p className="text-muted-foreground truncate text-sm">
                      {[
                        q.client_name,
                        q.event_date ? fmtDate(q.event_date) : null,
                        q.city,
                        q.guests ? `${num(q.guests)} guests` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-foreground font-bold">
                      {money(q.total, qCurrency)}
                    </p>
                    <StatusPill status={q.status} />
                  </div>
                </div>

                {lineItems.length ? (
                  <ul className="border-border mt-3 space-y-1 border-t pt-3 text-sm">
                    {lineItems.slice(0, 4).map((item, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span className="text-muted-foreground min-w-0 truncate">
                          {item.name}
                          {item.qty !== 1 ? ` × ${item.qty}` : ''}
                        </span>
                        <span className="shrink-0">
                          {money(item.qty * item.rate, qCurrency)}
                        </span>
                      </li>
                    ))}
                    {lineItems.length > 4 ? (
                      <li className="text-muted-foreground text-xs">
                        +{lineItems.length - 4} more items
                      </li>
                    ) : null}
                  </ul>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2">
                  {q.public_token ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        copyWithToast(quoteUrl(q.public_token!), 'Quote link')
                      }
                    >
                      <Link2 aria-hidden /> Copy public link
                    </Button>
                  ) : null}
                  {q.public_token && phoneDigits ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      render={
                        <a
                          href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(
                            `Hi ${q.client_name ?? ''}, here is your quotation: ${quoteUrl(q.public_token)}`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                        />
                      }
                    >
                      WhatsApp to client
                    </Button>
                  ) : null}
                  <Button type="button" variant="outline" size="sm" disabled={busyId === q.id} onClick={() => copyPortalLink(q)}>
                    <Link2 aria-hidden /> Client portal link
                  </Button>
                  {status === 'draft' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busyId === q.id}
                      onClick={() => setStatus(q, 'sent')}
                    >
                      Mark sent
                    </Button>
                  ) : null}
                  {status === 'sent' ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === q.id}
                      onClick={() => setStatus(q, 'accepted')}
                    >
                      <Check aria-hidden /> Mark accepted
                    </Button>
                  ) : null}
                </div>
              </CardRow>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Payments                                                            */
/* ------------------------------------------------------------------ */

export function PaymentsTab({
  payments,
  quotations,
  mutations,
  defaultCurrency,
}: {
  payments: Payment[];
  quotations: Quotation[];
  mutations: StudioMutations;
  defaultCurrency: string;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [quotationId, setQuotationId] = useState('');
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [upiLink, setUpiLink] = useState('');
  const [paymentLink, setPaymentLink] = useState('');

  const quoteById = useMemo(
    () => new Map(quotations.map((q) => [q.id, q])),
    [quotations]
  );

  const summary = useMemo(() => {
    const paid = payments.filter(
      (p) => (p.status ?? '').toLowerCase() === 'paid'
    );
    const pending = payments.filter(
      (p) => (p.status ?? '').toLowerCase() !== 'paid'
    );
    const overdue = pending.filter((p) => isPastDate(p.due_date));
    return [
      {
        label: 'Collected',
        value: money(
          paid.reduce((s, p) => s + num(p.amount), 0),
          defaultCurrency
        ),
      },
      {
        label: 'Pending',
        value: money(
          pending.reduce((s, p) => s + num(p.amount), 0),
          defaultCurrency
        ),
      },
      {
        label: 'Overdue',
        value: String(overdue.length),
        tone: overdue.length ? ('warn' as const) : undefined,
      },
    ];
  }, [payments, defaultCurrency]);

  const save = async () => {
    if (!label.trim()) {
      toast.error('Add a label, e.g. Advance');
      return;
    }
    if (num(amount) <= 0) {
      toast.error('Add an amount');
      return;
    }
    setSaving(true);
    const row = await mutations.insert('payments', {
      quotation_id: quotationId || null,
      label: label.trim(),
      amount: num(amount),
      due_date: dueDate || null,
      status: 'pending',
      upi_link: upiLink.trim() || null,
      payment_link: paymentLink.trim() || null,
    });
    setSaving(false);
    if (row) {
      toast.success('Payment added');
      setQuotationId('');
      setLabel('');
      setAmount('');
      setDueDate('');
      setUpiLink('');
      setPaymentLink('');
      setOpen(false);
    }
  };

  const togglePaid = async (p: Payment) => {
    const next = (p.status ?? '').toLowerCase() === 'paid' ? 'pending' : 'paid';
    setBusyId(p.id);
    const ok = await mutations.update('payments', p.id, { status: next });
    setBusyId(null);
    if (ok) toast.success(next === 'paid' ? 'Marked paid' : 'Marked pending');
  };

  const sorted = useMemo(
    () =>
      [...payments].sort((a, b) => {
        const aPaid = (a.status ?? '').toLowerCase() === 'paid' ? 1 : 0;
        const bPaid = (b.status ?? '').toLowerCase() === 'paid' ? 1 : 0;
        if (aPaid !== bPaid) return aPaid - bPaid;
        return (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999');
      }),
    [payments]
  );

  return (
    <div className="space-y-4">
      <SummaryChips chips={summary} />

      <AddForm
        open={open}
        onToggle={setOpen}
        addLabel="Add payment"
        title="Add payment"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Quotation (optional)">
            <select
              className={selectCls}
              value={quotationId}
              onChange={(e) => setQuotationId(e.target.value)}
            >
              <option value="">No quotation</option>
              {quotations.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.client_name || q.title || 'Quotation'} —{' '}
                  {money(q.total, q.currency || defaultCurrency)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Label *">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Advance / Balance"
              autoComplete="off"
            />
          </Field>
          <Field label="Amount *">
            <Input
              type="number"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              inputMode="decimal"
            />
          </Field>
          <Field label="Due date">
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </Field>
          <Field label="UPI ID or UPI link">
            <Input
              value={upiLink}
              onChange={(e) => setUpiLink(e.target.value)}
              placeholder="name@bank or upi://pay?…"
              autoComplete="off"
            />
          </Field>
          <Field label="Payment link">
            <Input
              value={paymentLink}
              onChange={(e) => setPaymentLink(e.target.value)}
              placeholder="https://…"
              inputMode="url"
              autoComplete="off"
            />
          </Field>
        </div>
        <Button
          type="button"
          className="mt-4 w-full sm:w-auto"
          disabled={saving}
          onClick={save}
        >
          {saving ? 'Saving…' : 'Add payment'}
        </Button>
      </AddForm>

      {sorted.length === 0 ? (
        <EmptyState
          title="No payments yet"
          hint="Add advance and balance payments, then share the UPI or payment link with the client."
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((p) => {
            const paid = (p.status ?? '').toLowerCase() === 'paid';
            const overdue = !paid && isPastDate(p.due_date);
            const quote = p.quotation_id
              ? quoteById.get(p.quotation_id)
              : undefined;
            const upi = upiPayLink(p.upi_link, num(p.amount), p.label);
            return (
              <CardRow key={p.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-semibold">
                      {p.label || 'Payment'}
                    </p>
                    <p
                      className={cn(
                        'truncate text-sm',
                        overdue
                          ? 'text-destructive font-medium'
                          : 'text-muted-foreground'
                      )}
                    >
                      {[
                        quote?.client_name,
                        p.due_date
                          ? `${overdue ? 'Overdue · ' : 'Due '}${fmtDate(p.due_date)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-foreground font-bold">
                      {money(p.amount, quote?.currency || defaultCurrency)}
                    </p>
                    <StatusPill status={overdue ? 'overdue' : p.status} />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={paid ? 'outline' : 'default'}
                    size="sm"
                    disabled={busyId === p.id}
                    onClick={() => togglePaid(p)}
                  >
                    <Check aria-hidden /> {paid ? 'Mark pending' : 'Mark paid'}
                  </Button>
                  {upi ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => copyWithToast(upi, 'UPI link')}
                    >
                      <Copy aria-hidden /> Copy UPI link
                    </Button>
                  ) : null}
                  {p.payment_link ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          copyWithToast(p.payment_link!, 'Payment link')
                        }
                      >
                        <Copy aria-hidden /> Copy payment link
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        render={
                          <a
                            href={p.payment_link}
                            target="_blank"
                            rel="noreferrer"
                          />
                        }
                      >
                        <ExternalLink aria-hidden /> Open
                      </Button>
                    </>
                  ) : null}
                </div>
              </CardRow>
            );
          })}
        </div>
      )}
    </div>
  );
}
