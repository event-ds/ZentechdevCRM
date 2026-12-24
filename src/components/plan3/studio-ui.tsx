'use client';

/** Small shared building blocks for the Plan 3 Studio tabs. */

import type { ReactNode } from 'react';
import { Plus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { prettyStatus, statusTone } from './studio-types';

/** Native select/textarea styling matched to the app Input component. */
export const selectCls =
  'h-11 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:text-sm dark:bg-input/30 [&>option]:bg-popover [&>option]:text-popover-foreground';

export const textareaCls =
  'w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm dark:bg-input/30';

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('block min-w-0', className)}>
      <span className="text-muted-foreground mb-1 block text-xs font-medium">
        {label}
      </span>
      {children}
    </label>
  );
}

export function StatusPill({ status }: { status: string | null | undefined }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold',
        statusTone(status)
      )}
    >
      {prettyStatus(status)}
    </span>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="border-border rounded-2xl border border-dashed px-4 py-10 text-center">
      <p className="text-foreground text-sm font-medium">{title}</p>
      {hint ? (
        <p className="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SummaryChips({
  chips,
}: {
  chips: { label: string; value: string; tone?: 'default' | 'warn' }[];
}) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {chips.map((chip) => (
        <div
          key={chip.label}
          className="border-border bg-card min-w-0 rounded-2xl border px-3 py-2.5"
        >
          <p className="text-muted-foreground truncate text-[11px] font-medium tracking-wide uppercase">
            {chip.label}
          </p>
          <p
            className={cn(
              'text-foreground truncate text-base font-bold sm:text-lg',
              chip.tone === 'warn' && 'text-destructive'
            )}
          >
            {chip.value}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * Collapsible "add" form shell: a full-width Add button on mobile that
 * expands into a card form. Keeps every tab list-first and clean.
 */
export function AddForm({
  open,
  onToggle,
  addLabel,
  title,
  children,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  addLabel: string;
  title: string;
  children: ReactNode;
}) {
  if (!open) {
    return (
      <Button
        type="button"
        className="w-full sm:w-auto"
        onClick={() => onToggle(true)}
      >
        <Plus aria-hidden /> {addLabel}
      </Button>
    );
  }
  return (
    <section className="border-border bg-card rounded-2xl border p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-foreground text-sm font-semibold">{title}</h3>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close form"
          onClick={() => onToggle(false)}
        >
          <X aria-hidden />
        </Button>
      </div>
      {children}
    </section>
  );
}

export function CardRow({ children }: { children: ReactNode }) {
  return (
    <article className="border-border bg-card rounded-2xl border p-4">
      {children}
    </article>
  );
}
