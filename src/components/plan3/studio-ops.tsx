'use client';

/**
 * Studio tabs: Dates, Follow-ups, Leads, Reviews, Events, ROI.
 * ROI is computed live from quotations + payments already loaded —
 * no extra queries and no invented numbers.
 */

import { useMemo, useState } from 'react';
import {
  BellRing,
  CalendarDays,
  Check,
  Copy,
  ExternalLink,
  Star,
  TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  copyText,
  fmtDate,
  fmtDateTime,
  isPastDate,
  money,
  num,
  prettyStatus,
  reasonList,
  type DateHold,
  type EventTask,
  type Followup,
  type LeadScore,
  type Payment,
  type Quotation,
  type Review,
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

/** Render-stable "now" for overdue checks (house pattern). */
function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}

async function copyWithToast(text: string, label: string) {
  const ok = await copyText(text);
  if (ok) toast.success(`${label} copied`);
  else toast.error(`Could not copy ${label.toLowerCase()}`);
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const INACTIVE_HOLD = new Set(['released', 'cancelled', 'expired']);

export function DatesTab({
  dateHolds,
  quotations,
  mutations,
}: {
  dateHolds: DateHold[];
  quotations: Quotation[];
  mutations: StudioMutations;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [eventDate, setEventDate] = useState('');
  const [status, setStatus] = useState('hold');
  const [note, setNote] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const now = useNow();

  const activeByDate = useMemo(() => {
    const map = new Map<string, DateHold[]>();
    for (const hold of dateHolds) {
      if (!hold.event_date) continue;
      if (INACTIVE_HOLD.has((hold.status ?? '').toLowerCase())) continue;
      const key = hold.event_date.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), hold]);
    }
    return map;
  }, [dateHolds]);

  const conflict = useMemo(() => {
    if (!eventDate) return null;
    const holds = activeByDate.get(eventDate) ?? [];
    const acceptedQuotes = quotations.filter(
      (q) =>
        q.event_date?.slice(0, 10) === eventDate &&
        (q.status ?? '').toLowerCase() === 'accepted'
    );
    if (!holds.length && !acceptedQuotes.length) return null;
    return { holds: holds.length, accepted: acceptedQuotes.length };
  }, [eventDate, activeByDate, quotations]);

  const save = async () => {
    if (!eventDate) {
      toast.error('Pick the event date');
      return;
    }
    setSaving(true);
    const row = await mutations.insert('dateHolds', {
      event_date: eventDate,
      status,
      note: note.trim() || null,
      expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
    });
    setSaving(false);
    if (row) {
      toast.success(status === 'booked' ? 'Date booked' : 'Date held');
      setEventDate('');
      setNote('');
      setExpiresAt('');
      setStatus('hold');
      setOpen(false);
    }
  };

  const setHoldStatus = async (hold: DateHold, next: string) => {
    setBusyId(hold.id);
    const ok = await mutations.update('dateHolds', hold.id, {
      status: next,
    });
    setBusyId(null);
    if (ok) toast.success(`Date ${next}`);
  };

  const sorted = useMemo(
    () =>
      [...dateHolds].sort((a, b) =>
        (a.event_date ?? '9999').localeCompare(b.event_date ?? '9999')
      ),
    [dateHolds]
  );

  const confirmed = dateHolds.filter(
    (h) => (h.status ?? '').toLowerCase() === 'booked'
  ).length;
  const conflicts = [...activeByDate.values()].filter(
    (holds) => holds.length > 1
  ).length;

  return (
    <div className="space-y-4">
      <SummaryChips
        chips={[
          { label: 'Holds', value: String(dateHolds.length) },
          { label: 'Confirmed', value: String(confirmed) },
          {
            label: 'Conflicts',
            value: String(conflicts),
            tone: conflicts ? 'warn' : undefined,
          },
        ]}
      />

      <AddForm
        open={open}
        onToggle={setOpen}
        addLabel="Hold a date"
        title="Hold a date"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Event date *">
            <Input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
            />
          </Field>
          <Field label="Status">
            <select
              className={selectCls}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="hold">Hold</option>
              <option value="booked">Booked</option>
            </select>
          </Field>
          <Field label="Note">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Sharma wedding enquiry"
              autoComplete="off"
            />
          </Field>
          <Field label="Hold expires">
            <Input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
          </Field>
        </div>

        {conflict ? (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              {fmtDate(eventDate)} already has{' '}
              {conflict.holds
                ? `${conflict.holds} active hold${conflict.holds > 1 ? 's' : ''}`
                : ''}
              {conflict.holds && conflict.accepted ? ' and ' : ''}
              {conflict.accepted
                ? `${conflict.accepted} accepted quotation${conflict.accepted > 1 ? 's' : ''}`
                : ''}
              . Check before promising this date.
            </span>
          </p>
        ) : null}

        <Button
          type="button"
          className="mt-4 w-full sm:w-auto"
          disabled={saving}
          onClick={save}
        >
          {saving ? 'Saving…' : conflict ? 'Save anyway' : 'Save date'}
        </Button>
      </AddForm>

      {sorted.length === 0 ? (
        <EmptyState
          title="No dates held yet"
          hint="Hold enquiry dates here so two clients never get promised the same day."
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((hold) => {
            const key = hold.event_date?.slice(0, 10) ?? '';
            const clash =
              !INACTIVE_HOLD.has((hold.status ?? '').toLowerCase()) &&
              (activeByDate.get(key)?.length ?? 0) > 1;
            const expired =
              hold.expires_at &&
              new Date(hold.expires_at).getTime() < now &&
              !INACTIVE_HOLD.has((hold.status ?? '').toLowerCase());
            return (
              <CardRow key={hold.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="bg-muted text-muted-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl">
                      <CalendarDays aria-hidden className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-foreground font-semibold">
                        {fmtDate(hold.event_date)}
                      </p>
                      <p className="text-muted-foreground truncate text-sm">
                        {[
                          hold.note,
                          hold.expires_at
                            ? `${expired ? 'Expired' : 'Expires'} ${fmtDateTime(hold.expires_at)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusPill status={hold.status} />
                    {clash ? (
                      <span className="bg-destructive/10 text-destructive inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold">
                        <TriangleAlert aria-hidden className="size-3" />
                        Conflict
                      </span>
                    ) : null}
                  </div>
                </div>
                {!INACTIVE_HOLD.has((hold.status ?? '').toLowerCase()) ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(hold.status ?? '').toLowerCase() !== 'booked' ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === hold.id}
                        onClick={() => setHoldStatus(hold, 'booked')}
                      >
                        <Check aria-hidden /> Confirm
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === hold.id}
                      onClick={() => setHoldStatus(hold, 'released')}
                    >
                      Release
                    </Button>
                  </div>
                ) : null}
              </CardRow>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                          */
/* ------------------------------------------------------------------ */

const FOLLOWUP_KINDS = [
  'call',
  'whatsapp',
  'email',
  'payment',
  'review',
  'general',
];

export function FollowupsTab({
  followups,
  mutations,
}: {
  followups: Followup[];
  mutations: StudioMutations;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [kind, setKind] = useState('whatsapp');
  const [dueAt, setDueAt] = useState('');
  const [message, setMessage] = useState('');
  const now = useNow();

  const save = async () => {
    if (!dueAt) {
      toast.error('Pick when this follow-up is due');
      return;
    }
    setSaving(true);
    const row = await mutations.insert('followups', {
      kind,
      due_at: new Date(dueAt).toISOString(),
      status: 'pending',
      message: message.trim() || null,
    });
    setSaving(false);
    if (row) {
      toast.success('Follow-up added');
      setDueAt('');
      setMessage('');
      setKind('whatsapp');
      setOpen(false);
    }
  };

  const toggle = async (f: Followup) => {
    const done = (f.status ?? '').toLowerCase() === 'done';
    setBusyId(f.id);
    const ok = await mutations.update('followups', f.id, {
      status: done ? 'pending' : 'done',
    });
    setBusyId(null);
    if (ok) toast.success(done ? 'Reopened' : 'Done');
  };

  const sorted = useMemo(
    () =>
      [...followups].sort((a, b) => {
        const aDone = (a.status ?? '').toLowerCase() === 'done' ? 1 : 0;
        const bDone = (b.status ?? '').toLowerCase() === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999');
      }),
    [followups]
  );

  const pending = followups.filter(
    (f) => (f.status ?? '').toLowerCase() !== 'done'
  );
  const overdue = pending.filter(
    (f) => f.due_at && new Date(f.due_at).getTime() < now
  );

  return (
    <div className="space-y-4">
      <SummaryChips
        chips={[
          { label: 'Pending', value: String(pending.length) },
          {
            label: 'Overdue',
            value: String(overdue.length),
            tone: overdue.length ? 'warn' : undefined,
          },
          {
            label: 'Done',
            value: String(followups.length - pending.length),
          },
        ]}
      />

      <AddForm
        open={open}
        onToggle={setOpen}
        addLabel="Add follow-up"
        title="Add follow-up"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Kind">
            <select
              className={selectCls}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {FOLLOWUP_KINDS.map((k) => (
                <option key={k} value={k}>
                  {prettyStatus(k)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Due *">
            <Input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Message / note" className="mt-3">
          <textarea
            className={textareaCls}
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g. Ask Priya if the quotation works for her."
          />
        </Field>
        <Button
          type="button"
          className="mt-4 w-full sm:w-auto"
          disabled={saving}
          onClick={save}
        >
          {saving ? 'Saving…' : 'Add follow-up'}
        </Button>
      </AddForm>

      {sorted.length === 0 ? (
        <EmptyState
          title="No follow-ups yet"
          hint="Add the next nudge for every open enquiry so nothing goes cold."
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((f) => {
            const done = (f.status ?? '').toLowerCase() === 'done';
            const late =
              !done && f.due_at && new Date(f.due_at).getTime() < now;
            return (
              <CardRow key={f.id}>
                <div className="flex items-start gap-3">
                  <span className="bg-muted text-muted-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl">
                    <BellRing aria-hidden className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p
                        className={cn(
                          'text-foreground font-semibold',
                          done && 'text-muted-foreground line-through'
                        )}
                      >
                        {prettyStatus(f.kind)} follow-up
                      </p>
                      <StatusPill status={late ? 'overdue' : f.status} />
                    </div>
                    <p
                      className={cn(
                        'text-sm',
                        late
                          ? 'text-destructive font-medium'
                          : 'text-muted-foreground'
                      )}
                    >
                      {f.due_at
                        ? `Due ${fmtDateTime(f.due_at)}`
                        : 'No due date'}
                    </p>
                    {f.message ? (
                      <p className="text-foreground mt-1 text-sm">
                        {f.message}
                      </p>
                    ) : null}
                    <Button
                      type="button"
                      variant={done ? 'outline' : 'secondary'}
                      size="sm"
                      className="mt-3"
                      disabled={busyId === f.id}
                      onClick={() => toggle(f)}
                    >
                      <Check aria-hidden /> {done ? 'Reopen' : 'Mark done'}
                    </Button>
                  </div>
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
/* Leads                                                               */
/* ------------------------------------------------------------------ */

export function LeadsTab({ leadScores }: { leadScores: LeadScore[] }) {
  const sorted = useMemo(
    () => [...leadScores].sort((a, b) => num(b.score) - num(a.score)),
    [leadScores]
  );
  const hot = leadScores.filter(
    (l) => (l.band ?? '').toLowerCase() === 'hot'
  ).length;
  const avg = leadScores.length
    ? Math.round(
        leadScores.reduce((s, l) => s + num(l.score), 0) / leadScores.length
      )
    : 0;

  return (
    <div className="space-y-4">
      <SummaryChips
        chips={[
          { label: 'Scored leads', value: String(leadScores.length) },
          { label: 'Hot', value: String(hot) },
          { label: 'Avg score', value: String(avg) },
        ]}
      />
      {sorted.length === 0 ? (
        <EmptyState
          title="No scored leads yet"
          hint="Lead scores will appear here as enquiries are scored, hottest first."
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((lead) => {
            const reasons = reasonList(lead.reasons);
            const name =
              lead.name ||
              lead.client_name ||
              lead.contact_name ||
              lead.phone ||
              'Lead';
            return (
              <CardRow key={lead.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-semibold">
                      {name}
                    </p>
                    {lead.summary ? (
                      <p className="text-muted-foreground mt-0.5 text-sm">
                        {lead.summary}
                      </p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-foreground text-xl leading-none font-bold">
                      {num(lead.score)}
                    </p>
                    <div className="mt-1">
                      <StatusPill status={lead.band} />
                    </div>
                  </div>
                </div>
                {reasons.length ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {reasons.map((reason, i) => (
                      <span
                        key={i}
                        className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium"
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                ) : null}
              </CardRow>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reviews                                                             */
/* ------------------------------------------------------------------ */

function Stars({ rating }: { rating: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`${rating} of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden
          className={cn(
            'size-4',
            n <= rating
              ? 'fill-amber-400 text-amber-400'
              : 'text-muted-foreground/40'
          )}
        />
      ))}
    </span>
  );
}

export function ReviewsTab({
  reviews,
  mutations,
}: {
  reviews: Review[];
  mutations: StudioMutations;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rating, setRating] = useState('5');
  const [status, setStatus] = useState('requested');
  const [googleUrl, setGoogleUrl] = useState('');
  const [referralCode, setReferralCode] = useState('');

  const save = async () => {
    setSaving(true);
    const row = await mutations.insert('reviews', {
      rating: num(rating) || null,
      status,
      google_review_url: googleUrl.trim() || null,
      referral_code: referralCode.trim() || null,
    });
    setSaving(false);
    if (row) {
      toast.success('Review request added');
      setRating('5');
      setStatus('pending');
      setGoogleUrl('');
      setReferralCode('');
      setOpen(false);
    }
  };

  const markReceived = async (review: Review) => {
    setBusyId(review.id);
    const ok = await mutations.update('reviews', review.id, {
      status: 'received',
    });
    setBusyId(null);
    if (ok) toast.success('Marked received');
  };

  const rated = reviews.filter((r) => num(r.rating) > 0);
  const avg = rated.length
    ? (rated.reduce((s, r) => s + num(r.rating), 0) / rated.length).toFixed(1)
    : '—';
  const received = reviews.filter(
    (r) => (r.status ?? '').toLowerCase() === 'received'
  ).length;

  return (
    <div className="space-y-4">
      <SummaryChips
        chips={[
          { label: 'Requests', value: String(reviews.length) },
          { label: 'Received', value: String(received) },
          { label: 'Avg rating', value: avg },
        ]}
      />

      <AddForm
        open={open}
        onToggle={setOpen}
        addLabel="Add review request"
        title="Add review request"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Rating">
            <select
              className={selectCls}
              value={rating}
              onChange={(e) => setRating(e.target.value)}
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} star{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select
              className={selectCls}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="requested">Requested</option>
              <option value="received">Received</option>
              <option value="private_feedback">Private feedback</option>
            </select>
          </Field>
          <Field label="Google review URL">
            <Input
              value={googleUrl}
              onChange={(e) => setGoogleUrl(e.target.value)}
              placeholder="https://g.page/…"
              inputMode="url"
              autoComplete="off"
            />
          </Field>
          <Field label="Referral code">
            <Input
              value={referralCode}
              onChange={(e) => setReferralCode(e.target.value)}
              placeholder="e.g. PRIYA10"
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
          {saving ? 'Saving…' : 'Add review request'}
        </Button>
      </AddForm>

      {reviews.length === 0 ? (
        <EmptyState
          title="No review requests yet"
          hint="Track Google review asks and referral codes after every event."
        />
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
            <CardRow key={review.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Stars rating={Math.round(num(review.rating))} />
                  <p className="text-muted-foreground mt-1 truncate text-sm">
                    {[
                      review.client_name,
                      review.referral_code
                        ? `Referral ${review.referral_code}`
                        : null,
                      review.created_at ? fmtDate(review.created_at) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </p>
                </div>
                <StatusPill status={review.status} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(review.status ?? '').toLowerCase() === 'requested' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busyId === review.id}
                    onClick={() => markReceived(review)}
                  >
                    <Check aria-hidden /> Mark received
                  </Button>
                ) : null}
                {review.google_review_url ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        copyWithToast(review.google_review_url!, 'Review link')
                      }
                    >
                      <Copy aria-hidden /> Copy review link
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      render={
                        <a
                          href={review.google_review_url}
                          target="_blank"
                          rel="noreferrer"
                        />
                      }
                    >
                      <ExternalLink aria-hidden /> Open
                    </Button>
                  </>
                ) : null}
                {review.referral_code ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      copyWithToast(review.referral_code!, 'Referral code')
                    }
                  >
                    <Copy aria-hidden /> Copy referral code
                  </Button>
                ) : null}
              </div>
            </CardRow>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Events (tasks + vendors)                                            */
/* ------------------------------------------------------------------ */

export function EventsTab({
  eventTasks,
  mutations,
  defaultCurrency,
}: {
  eventTasks: EventTask[];
  mutations: StudioMutations;
  defaultCurrency: string;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [vendor, setVendor] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [vendorAmount, setVendorAmount] = useState('');
  const [vendorPaid, setVendorPaid] = useState('');

  const save = async () => {
    if (!title.trim()) {
      toast.error('Add a task title');
      return;
    }
    setSaving(true);
    const row = await mutations.insert('eventTasks', {
      title: title.trim(),
      vendor: vendor.trim() || null,
      due_date: dueDate || null,
      status: 'todo',
      vendor_amount: num(vendorAmount) || null,
      vendor_paid: num(vendorPaid) || 0,
    });
    setSaving(false);
    if (row) {
      toast.success('Task added');
      setTitle('');
      setVendor('');
      setDueDate('');
      setVendorAmount('');
      setVendorPaid('');
      setOpen(false);
    }
  };

  const toggleDone = async (task: EventTask) => {
    const done = (task.status ?? '').toLowerCase() === 'done';
    setBusyId(task.id);
    const ok = await mutations.update('eventTasks', task.id, {
      status: done ? 'todo' : 'done',
    });
    setBusyId(null);
    if (ok) toast.success(done ? 'Reopened' : 'Task done');
  };

  const payVendor = async (task: EventTask) => {
    setBusyId(task.id);
    const ok = await mutations.update('eventTasks', task.id, {
      vendor_paid: num(task.vendor_amount),
    });
    setBusyId(null);
    if (ok) toast.success('Vendor marked paid in full');
  };

  const sorted = useMemo(
    () =>
      [...eventTasks].sort((a, b) => {
        const aDone = (a.status ?? '').toLowerCase() === 'done' ? 1 : 0;
        const bDone = (b.status ?? '').toLowerCase() === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999');
      }),
    [eventTasks]
  );

  const vendorTotal = eventTasks.reduce((s, t) => s + num(t.vendor_amount), 0);
  const vendorPaidTotal = eventTasks.reduce(
    (s, t) => s + num(t.vendor_paid),
    0
  );
  const openTasks = eventTasks.filter(
    (t) => (t.status ?? '').toLowerCase() !== 'done'
  ).length;

  return (
    <div className="space-y-4">
      <SummaryChips
        chips={[
          { label: 'Open tasks', value: String(openTasks) },
          {
            label: 'Vendor total',
            value: money(vendorTotal, defaultCurrency),
          },
          {
            label: 'Vendor balance',
            value: money(vendorTotal - vendorPaidTotal, defaultCurrency),
            tone: vendorTotal - vendorPaidTotal > 0 ? 'warn' : undefined,
          },
        ]}
      />

      <AddForm
        open={open}
        onToggle={setOpen}
        addLabel="Add event task"
        title="Add event task"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Task *">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Book photographer"
              autoComplete="off"
            />
          </Field>
          <Field label="Vendor">
            <Input
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="e.g. LensCraft Studio"
              autoComplete="off"
            />
          </Field>
          <Field label="Due date">
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vendor amount">
              <Input
                type="number"
                min="0"
                value={vendorAmount}
                onChange={(e) => setVendorAmount(e.target.value)}
                placeholder="0"
                inputMode="decimal"
              />
            </Field>
            <Field label="Already paid">
              <Input
                type="number"
                min="0"
                value={vendorPaid}
                onChange={(e) => setVendorPaid(e.target.value)}
                placeholder="0"
                inputMode="decimal"
              />
            </Field>
          </div>
        </div>
        <Button
          type="button"
          className="mt-4 w-full sm:w-auto"
          disabled={saving}
          onClick={save}
        >
          {saving ? 'Saving…' : 'Add task'}
        </Button>
      </AddForm>

      {sorted.length === 0 ? (
        <EmptyState
          title="No event tasks yet"
          hint="Plan vendor bookings and payments per event, all in one checklist."
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((task) => {
            const done = (task.status ?? '').toLowerCase() === 'done';
            const balance = num(task.vendor_amount) - num(task.vendor_paid);
            const late = !done && isPastDate(task.due_date);
            return (
              <CardRow key={task.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      className={cn(
                        'text-foreground truncate font-semibold',
                        done && 'text-muted-foreground line-through'
                      )}
                    >
                      {task.title || 'Task'}
                    </p>
                    <p
                      className={cn(
                        'truncate text-sm',
                        late
                          ? 'text-destructive font-medium'
                          : 'text-muted-foreground'
                      )}
                    >
                      {[
                        task.vendor,
                        task.due_date
                          ? `${late ? 'Overdue · ' : 'Due '}${fmtDate(task.due_date)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </p>
                    {num(task.vendor_amount) > 0 ? (
                      <p className="text-muted-foreground mt-1 text-sm">
                        Vendor {money(task.vendor_amount, defaultCurrency)} ·
                        paid {money(task.vendor_paid, defaultCurrency)}
                        {balance > 0
                          ? ` · balance ${money(balance, defaultCurrency)}`
                          : ' · settled'}
                      </p>
                    ) : null}
                  </div>
                  <StatusPill status={late ? 'overdue' : task.status} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={done ? 'outline' : 'secondary'}
                    size="sm"
                    disabled={busyId === task.id}
                    onClick={() => toggleDone(task)}
                  >
                    <Check aria-hidden /> {done ? 'Reopen' : 'Mark done'}
                  </Button>
                  {balance > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === task.id}
                      onClick={() => payVendor(task)}
                    >
                      Mark vendor paid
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
/* ROI                                                                 */
/* ------------------------------------------------------------------ */

function RoiBar({
  label,
  value,
  pct,
}: {
  label: string;
  value: string;
  pct: number;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="text-foreground font-semibold">{value}</span>
      </div>
      <div className="bg-muted mt-1 h-2 overflow-hidden rounded-full">
        <div
          className="bg-primary h-full rounded-full transition-all"
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
    </div>
  );
}

export function RoiTab({
  quotations,
  payments,
  followups,
  reviews,
  defaultCurrency,
}: {
  quotations: Quotation[];
  payments: Payment[];
  followups: Followup[];
  reviews: Review[];
  defaultCurrency: string;
}) {
  const stats = useMemo(() => {
    const accepted = quotations.filter(
      (q) => (q.status ?? '').toLowerCase() === 'accepted'
    );
    const quotedValue = quotations.reduce((s, q) => s + num(q.total), 0);
    const acceptedValue = accepted.reduce((s, q) => s + num(q.total), 0);
    const collected = payments
      .filter((p) => (p.status ?? '').toLowerCase() === 'paid')
      .reduce((s, p) => s + num(p.amount), 0);
    const pending = payments
      .filter((p) => (p.status ?? '').toLowerCase() !== 'paid')
      .reduce((s, p) => s + num(p.amount), 0);
    const conversion = quotations.length
      ? Math.round((accepted.length / quotations.length) * 100)
      : 0;
    const collectionRate = acceptedValue
      ? Math.round((collected / acceptedValue) * 100)
      : 0;
    const avgQuote = quotations.length ? quotedValue / quotations.length : 0;
    const followupsDone = followups.filter(
      (f) => (f.status ?? '').toLowerCase() === 'done'
    ).length;
    const rated = reviews.filter((r) => num(r.rating) > 0);
    const avgRating = rated.length
      ? (rated.reduce((s, r) => s + num(r.rating), 0) / rated.length).toFixed(1)
      : '—';
    return {
      accepted: accepted.length,
      quotedValue,
      acceptedValue,
      collected,
      pending,
      conversion,
      collectionRate,
      avgQuote,
      followupsDone,
      avgRating,
    };
  }, [quotations, payments, followups, reviews]);

  if (!quotations.length && !payments.length) {
    return (
      <EmptyState
        title="Nothing to measure yet"
        hint="Once quotations and payments exist, conversion and collection numbers appear here."
      />
    );
  }

  const cards: { label: string; value: string }[] = [
    { label: 'Quotations sent', value: String(quotations.length) },
    { label: 'Accepted', value: String(stats.accepted) },
    { label: 'Conversion', value: `${stats.conversion}%` },
    {
      label: 'Quoted value',
      value: money(stats.quotedValue, defaultCurrency),
    },
    {
      label: 'Accepted value',
      value: money(stats.acceptedValue, defaultCurrency),
    },
    { label: 'Collected', value: money(stats.collected, defaultCurrency) },
    {
      label: 'Still to collect',
      value: money(stats.pending, defaultCurrency),
    },
    {
      label: 'Avg quotation',
      value: money(stats.avgQuote, defaultCurrency),
    },
    {
      label: 'Follow-ups done',
      value: `${stats.followupsDone}/${followups.length}`,
    },
    { label: 'Avg rating', value: stats.avgRating },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
        {cards.map((card) => (
          <div
            key={card.label}
            className="border-border bg-card min-w-0 rounded-2xl border px-3 py-3"
          >
            <p className="text-muted-foreground truncate text-[11px] font-medium tracking-wide uppercase">
              {card.label}
            </p>
            <p className="text-foreground truncate text-lg font-bold">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <section className="border-border bg-card space-y-4 rounded-2xl border p-4">
        <h3 className="text-foreground text-sm font-semibold">
          Quotation → cash
        </h3>
        <RoiBar
          label="Accepted of quoted value"
          value={money(stats.acceptedValue, defaultCurrency)}
          pct={
            stats.quotedValue
              ? (stats.acceptedValue / stats.quotedValue) * 100
              : 0
          }
        />
        <RoiBar
          label={`Collected of accepted value (${stats.collectionRate}%)`}
          value={money(stats.collected, defaultCurrency)}
          pct={stats.collectionRate}
        />
        <RoiBar
          label="Pending payments"
          value={money(stats.pending, defaultCurrency)}
          pct={
            stats.collected + stats.pending
              ? (stats.pending / (stats.collected + stats.pending)) * 100
              : 0
          }
        />
        <p className="text-muted-foreground text-xs">
          Computed live from your quotations and payments in this studio.
        </p>
      </section>
    </div>
  );
}
