'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { Download, Share, SquarePlus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * "Install ZenTechDev" prompt.
 *
 * - Chromium (Android/desktop): captures `beforeinstallprompt`, shows
 *   our own card, and only fires the native dialog when the user taps
 *   Install. The browser decides when the event is offered at all.
 * - iOS/iPadOS Safari: no install API exists, so we show the manual
 *   Share → Add to Home Screen steps instead.
 * - Hidden entirely when already running standalone (installed), and
 *   snoozed for 30 days after any dismissal — including dismissing
 *   the native dialog — so it never nags.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISSED_KEY = 'zentechdev-pwa-install-dismissed-at';
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // iOS Safari's pre-standard flag for home-screen launches.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const isIosDevice =
    /iphone|ipad|ipod/i.test(ua) ||
    // iPadOS 13+ reports as MacIntel; touch points give it away.
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;
  // Only real Safari can Add to Home Screen — Chrome/Firefox/Edge on
  // iOS and in-app webviews (Instagram/Facebook) cannot.
  return (
    /safari/i.test(ua) &&
    !/crios|fxios|edgios|opios|fban|fbav|instagram/i.test(ua)
  );
}

function isSnoozed(): boolean {
  try {
    const dismissedAt = Number(localStorage.getItem(DISMISSED_KEY));
    return dismissedAt > 0 && Date.now() - dismissedAt < SNOOZE_MS;
  } catch {
    return false;
  }
}

function snooze() {
  try {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
  } catch {
    // Private mode etc. — worst case the card reappears next visit.
  }
}

type PromptKind = 'native' | 'ios' | null;

export function InstallPrompt() {
  const t = useTranslations('Pwa');
  const pathname = usePathname();
  const [kind, setKind] = useState<PromptKind>(null);
  const deferredPrompt = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandalone() || isSnoozed()) return;

    const onBeforeInstallPrompt = (event: Event) => {
      // Stop Chrome's mini-infobar; our card is the invitation.
      event.preventDefault();
      deferredPrompt.current = event as BeforeInstallPromptEvent;
      setKind('native');
    };
    const onAppInstalled = () => {
      deferredPrompt.current = null;
      setKind(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    // iOS never fires beforeinstallprompt; offer the manual steps
    // after a short delay so the card doesn't flash on first paint.
    let iosTimer: ReturnType<typeof setTimeout> | null = null;
    if (isIosSafari()) {
      iosTimer = setTimeout(() => setKind('ios'), 2500);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      if (iosTimer) clearTimeout(iosTimer);
    };
  }, []);

  const dismiss = useCallback(() => {
    snooze();
    setKind(null);
  }, []);

  const install = useCallback(async () => {
    const promptEvent = deferredPrompt.current;
    if (!promptEvent) return;
    deferredPrompt.current = null;
    setKind(null);
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    // Declining the native dialog counts as a dismissal too.
    if (outcome === 'dismissed') snooze();
  }, []);

  // Never cover the chat composer on inbox / Instagram.
  if (!kind || pathname === '/inbox' || pathname === '/instagram') return null;

  return (
    <div
      role="dialog"
      aria-label={t('installTitle')}
      className="fixed right-[max(0.75rem,env(safe-area-inset-right))] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-40 sm:left-auto sm:w-96 lg:bottom-4"
    >
      <div className="border-border bg-card text-card-foreground relative rounded-2xl border p-4 shadow-xl">
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('dismiss')}
          className="text-muted-foreground hover:bg-muted hover:text-foreground absolute top-2 right-2 rounded-md p-1.5 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="flex items-start gap-3 pr-6">
          {/* Plain <img>: the icon is a static brand asset the service
              worker already caches; next/image optimisation adds
              nothing at 48px. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="border-border h-12 w-12 shrink-0 rounded-xl border"
          />
          <div className="min-w-0">
            <p className="font-heading text-sm font-semibold">
              {t('installTitle')}
            </p>
            <p className="text-muted-foreground mt-0.5 text-sm">
              {t('installDescription')}
            </p>
          </div>
        </div>
        {kind === 'native' ? (
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={dismiss}>
              {t('notNow')}
            </Button>
            <Button size="sm" onClick={install}>
              <Download className="h-4 w-4" />
              {t('installButton')}
            </Button>
          </div>
        ) : (
          <ol className="text-muted-foreground mt-3 space-y-1.5 text-sm">
            <li className="flex items-center gap-2">
              <Share className="h-4 w-4 shrink-0 text-[#B08D57]" />
              {t('iosStepShare')}
            </li>
            <li className="flex items-center gap-2">
              <SquarePlus className="h-4 w-4 shrink-0 text-[#B08D57]" />
              {t('iosStepAdd')}
            </li>
          </ol>
        )}
      </div>
    </div>
  );
}
