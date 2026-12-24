'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Bot,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Camera,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  ShieldCheck,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { BrandLogo } from '@/components/brand-logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { PlanMatrixSection } from '@/components/plan3/plan-matrix-section';

/**
 * ZenDev hub — password-gated home for the internal team tools
 * (Automations, Flows, AI Agents) that were removed from client nav.
 *
 * The gate itself is server-side: middleware redirects locked visits
 * to the gated sections here with ?next=<path>, and the unlock
 * endpoint sets the httpOnly `zendev_session` cookie. This page only
 * reflects that state (GET /api/zendev/status) and collects the team
 * password (POST /api/zendev/unlock) / clears it (POST
 * /api/zendev/lock). Nothing here is a security boundary on its own.
 */

// `useSearchParams` needs a Suspense boundary or the production build
// bails this page out to pure CSR (same split as settings/login).
export default function ZenDevPage() {
  return (
    <Suspense fallback={null}>
      <ZenDevPageInner />
    </Suspense>
  );
}

type GateStatus = 'checking' | 'locked' | 'unlocked';

/** Only same-app paths may be honoured as a post-unlock destination. */
function safeNext(raw: string | null): string | null {
  if (!raw) return null;
  if (
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.startsWith('/\\') ||
    /[\u0000-\u001f\u007f]/.test(raw)
  )
    return null;
  // Never bounce back onto the hub itself (redirect loop).
  if (raw === '/zendev/api-keys' || raw === '/zendev/instagram') return raw;
  if (
    raw === '/zendev' ||
    raw.startsWith('/zendev/') ||
    raw.startsWith('/zendev?')
  ) {
    return null;
  }
  return raw;
}

interface HubLink {
  href: string;
  labelKey: string;
  descKey: string;
  icon: LucideIcon;
}

const TOOL_LINKS: HubLink[] = [
  {
    href: '/automations',
    labelKey: 'automations',
    descKey: 'automationsDesc',
    icon: Zap,
  },
  { href: '/flows', labelKey: 'flows', descKey: 'flowsDesc', icon: Workflow },
  { href: '/agents', labelKey: 'aiAgents', descKey: 'aiAgentsDesc', icon: Bot },
];

// API keys live only here behind the ZenDev lock (removed from client
// Settings); Templates is still a Settings section.
const ADVANCED_LINKS: HubLink[] = [
  {
    href: '/zendev/instagram',
    labelKey: 'instagram',
    descKey: 'instagramDesc',
    icon: Camera,
  },
  {
    href: '/zendev/api-keys',
    labelKey: 'apiKeys',
    descKey: 'apiKeysDesc',
    icon: KeyRound,
  },
  {
    href: '/settings?tab=templates',
    labelKey: 'templates',
    descKey: 'templatesDesc',
    icon: FileText,
  },
];

function ZenDevPageInner() {
  const t = useTranslations('ZenDev');
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get('next'));

  const [status, setStatus] = useState<GateStatus>('checking');
  const [checkFailed, setCheckFailed] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [locking, setLocking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/zendev/status', { cache: 'no-store' });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const data = (await res.json().catch(() => ({}))) as {
          unlocked?: boolean;
        };
        if (cancelled) return;
        if (data.unlocked) {
          // Arrived via a gated deep link with a live session: go
          // straight where they were headed instead of showing the hub.
          if (next) {
            router.replace(next);
            return;
          }
          setStatus('unlocked');
        } else {
          setStatus('locked');
        }
      } catch {
        if (cancelled) return;
        // Fail closed: show the lock screen, flag that the check failed.
        setCheckFailed(true);
        setStatus('locked');
      }
    })();
    return () => {
      cancelled = true;
    };
    // `next`/`router` are stable for this mount; check once on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onUnlock(event: FormEvent) {
    event.preventDefault();
    if (submitting || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/zendev/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        setPassword('');
        setCheckFailed(false);
        if (next) {
          router.replace(next);
          return;
        }
        setStatus('unlocked');
        return;
      }
      setError(
        res.status === 401 || res.status === 403
          ? t('wrongPassword')
          : t('unlockError')
      );
    } catch {
      setError(t('unlockError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function onLock() {
    if (locking) return;
    setLocking(true);
    setError(null);
    try {
      const res = await fetch('/api/zendev/lock', { method: 'POST' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      setStatus('locked');
    } catch {
      // Stay on the hub: never claim locked when the cookie may live.
      setError(t('lockError'));
    } finally {
      setLocking(false);
    }
  }

  if (status === 'checking') {
    return (
      <div
        className="flex flex-col items-center justify-center gap-3 py-24 text-center"
        aria-live="polite"
      >
        <Loader2 className="text-primary h-6 w-6 animate-spin" aria-hidden />
        <p className="text-muted-foreground text-sm">{t('loading')}</p>
      </div>
    );
  }

  if (status === 'locked') {
    return (
      <div className="mx-auto flex w-full max-w-sm flex-col items-center pt-6 sm:pt-14">
        <div className="w-full overflow-hidden rounded-3xl bg-gradient-to-b from-[#1F2A1F] to-[#0B0F0D] text-[#FFFAF0] shadow-[0_24px_60px_-24px_rgb(11_15_13/0.55)] ring-1 ring-[#B08D57]/35">
          <div className="flex flex-col items-center px-6 pt-9 pb-7 text-center">
            <BrandLogo className="h-14 w-14 rounded-2xl ring-1 ring-[#B08D57]/50" />
            <div className="relative mt-6 flex h-16 w-16 items-center justify-center rounded-full bg-[#B08D57]/15 ring-1 ring-[#B08D57]/45">
              <Lock className="h-7 w-7 text-[#D9C7A3]" aria-hidden />
            </div>
            <h1 className="font-heading mt-5 text-3xl font-semibold tracking-tight">
              {t('title')}
            </h1>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-[#FFFAF0]/65">
              <ShieldCheck className="h-4 w-4 text-[#B08D57]" aria-hidden />
              {t('subtitle')}
            </p>
          </div>

          <form onSubmit={onUnlock} className="px-6 pb-7" noValidate>
            <label
              htmlFor="zendev-password"
              className="text-xs font-semibold tracking-[0.08em] text-[#D9C7A3] uppercase"
            >
              {t('passwordLabel')}
            </label>
            <div className="relative mt-2">
              <Input
                id="zendev-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (error) setError(null);
                }}
                placeholder={t('passwordPlaceholder')}
                autoComplete="current-password"
                autoFocus
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'zendev-error' : undefined}
                className="h-12 rounded-xl border-white/15 bg-white/5 pr-12 text-base text-[#FFFAF0] placeholder:text-[#FFFAF0]/35 focus-visible:border-[#B08D57] focus-visible:ring-[#B08D57]/40 aria-invalid:border-red-300/60 aria-invalid:ring-red-300/25 max-sm:h-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={
                  showPassword ? t('hidePassword') : t('showPassword')
                }
                className="absolute inset-y-0 right-0 flex w-12 touch-manipulation items-center justify-center rounded-r-xl text-[#FFFAF0]/55 transition-colors select-none hover:text-[#FFFAF0] focus-visible:outline-2 focus-visible:outline-[#B08D57]"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" aria-hidden />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden />
                )}
              </button>
            </div>

            {(error || checkFailed) && (
              <p
                id="zendev-error"
                role="alert"
                className="mt-3 text-sm text-[#F2B8B5]"
              >
                {error ?? t('checkError')}
              </p>
            )}

            <Button
              type="submit"
              disabled={submitting || !password}
              className="mt-5 h-12 w-full rounded-xl bg-[#B08D57] text-base font-semibold text-[#0B0F0D] transition-transform hover:bg-[#C4A26E] active:scale-[0.99] disabled:opacity-45 max-sm:h-12"
            >
              {submitting ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <LockOpen className="h-5 w-5" aria-hidden />
              )}
              {submitting ? t('unlocking') : t('unlock')}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-foreground text-2xl font-semibold tracking-tight">
              {t('title')}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#B08D57]/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#8a6d3f] uppercase ring-1 ring-[#B08D57]/40 dark:text-[#D9C7A3]">
              <LockOpen className="h-3 w-3" aria-hidden />
              {t('unlocked')}
            </span>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('hubSubtitle')}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={onLock}
          disabled={locking}
          className="min-h-11 shrink-0 rounded-xl"
        >
          {locking ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Lock className="h-4 w-4" aria-hidden />
          )}
          {locking ? t('locking') : t('lock')}
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {error}
        </p>
      )}

      <HubSection title={t('toolsTitle')} links={TOOL_LINKS} t={t} />
      <HubSection title={t('advancedTitle')} links={ADVANCED_LINKS} t={t} />
      <PlanMatrixSection />
    </div>
  );
}

function HubSection({
  title,
  links,
  t,
}: {
  title: string;
  links: HubLink[];
  t: ReturnType<typeof useTranslations<'ZenDev'>>;
}) {
  return (
    <section className="mt-7">
      <h2 className="text-muted-foreground px-1 text-[11px] font-semibold tracking-[0.09em] uppercase">
        {title}
      </h2>
      <div className="border-border bg-card mt-2 overflow-hidden rounded-2xl border shadow-[var(--card-shadow)]">
        {links.map((link, index) => {
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                'active:bg-muted hover:bg-muted/60 focus-visible:outline-ring flex min-h-16 touch-manipulation items-center gap-3.5 px-4 py-3.5 transition-colors select-none focus-visible:outline-2 focus-visible:-outline-offset-2',
                index > 0 && 'border-border border-t'
              )}
            >
              <span className="bg-primary-soft text-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-foreground block truncate text-[15px] font-semibold">
                  {t(link.labelKey as never)}
                </span>
                <span className="text-muted-foreground block truncate text-sm">
                  {t(link.descKey as never)}
                </span>
              </span>
              <ChevronRight
                className="text-muted-foreground h-5 w-5 shrink-0"
                aria-hidden
              />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
