'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';

import { brand } from '@/lib/brand.config';

/**
 * In-app launch splash — the branded loading screen seen when the
 * installed app (or a fresh browser tab) first opens.
 *
 * Layering with the OS splashes:
 *   - Android installed: Chrome shows manifest background + icon,
 *     then this screen takes over until the app is ready.
 *   - iOS installed: apple-touch-startup-image (public/brand/splash)
 *     shows first, then this screen — same Obsidian background and
 *     logo position, so the handover is seamless.
 *   - Browser: shows once per tab session on first load.
 *
 * Behaviour rules: never fake progress, never block. It dismisses as
 * soon as the window has loaded (with a short minimum so it doesn't
 * blink), hard-capped at ~1.2s even if something hangs, then fades.
 * sessionStorage keeps it to once per session — client-side
 * navigations never remount the root layout anyway, and reloads in
 * the same session skip straight to the app. Animation is a gentle
 * pulse/fade and is disabled under prefers-reduced-motion.
 */

const SESSION_KEY = 'zentechdev-splash-shown';
const MIN_VISIBLE_MS = 450;
const MAX_VISIBLE_MS = 1200;
const FADE_MS = 300;

type Phase = 'visible' | 'fading' | 'gone';

// Whether the splash already ran this session, captured once on the
// client (the effect below sets the flag, so re-reading storage on
// later renders would hide the splash mid-show). Server snapshot is
// false: the splash is in the SSR HTML so first paint is branded.
let shownThisSession: boolean | null = null;
const noopSubscribe = () => () => {};
function useAlreadyShown(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => {
      if (shownThisSession === null) {
        try {
          shownThisSession = sessionStorage.getItem(SESSION_KEY) === '1';
        } catch {
          shownThisSession = false;
        }
      }
      return shownThisSession;
    },
    () => false
  );
}

export function AppSplash() {
  const t = useTranslations('Pwa');
  const alreadyShown = useAlreadyShown();
  const [phase, setPhase] = useState<Phase>('visible');

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Storage unavailable — splash simply shows on each load.
    }
    if (alreadyShown) return;

    const startedAt = performance.now();
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    let goneTimer: ReturnType<typeof setTimeout> | null = null;
    let dismissed = false;

    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      const elapsed = performance.now() - startedAt;
      const wait = Math.min(
        Math.max(MIN_VISIBLE_MS - elapsed, 0),
        MAX_VISIBLE_MS
      );
      fadeTimer = setTimeout(() => {
        setPhase('fading');
        goneTimer = setTimeout(() => setPhase('gone'), FADE_MS);
      }, wait);
    };

    if (document.readyState === 'complete') {
      dismiss();
    } else {
      window.addEventListener('load', dismiss, { once: true });
    }
    // Hard cap: a hung asset must never trap the user on the splash.
    const capTimer = setTimeout(dismiss, MAX_VISIBLE_MS);

    return () => {
      window.removeEventListener('load', dismiss);
      clearTimeout(capTimer);
      if (fadeTimer) clearTimeout(fadeTimer);
      if (goneTimer) clearTimeout(goneTimer);
    };
  }, [alreadyShown]);

  if (alreadyShown || phase === 'gone') return null;

  return (
    <div
      role="status"
      aria-label={brand.name}
      aria-hidden={phase === 'fading'}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0B0F0D] transition-opacity duration-300 ${
        phase === 'fading' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <style>{`
        @keyframes ztd-splash-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.82; transform: scale(0.985); }
        }
        @keyframes ztd-splash-rise {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .ztd-splash-mark { animation: ztd-splash-pulse 1.6s ease-in-out infinite; }
        .ztd-splash-text { animation: ztd-splash-rise 0.45s ease-out both; }
        @media (prefers-reduced-motion: reduce) {
          .ztd-splash-mark, .ztd-splash-text { animation: none; }
        }
      `}</style>
      {/* Plain <img>: static brand asset, also precached by the SW. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/logo-mark-transparent.png?v=3"
        alt=""
        width={112}
        height={112}
        className="ztd-splash-mark h-28 w-28"
      />
      <div className="ztd-splash-text mt-2 flex flex-col items-center">
        <p className="font-heading text-xl font-semibold tracking-tight text-[#FFFAF0]">
          {brand.name}
        </p>
        <span aria-hidden className="mt-3 h-px w-12 bg-[#B08D57]" />
        <p className="mt-3 text-sm text-[#FFFAF0]/60">{t('splashTagline')}</p>
      </div>
    </div>
  );
}
