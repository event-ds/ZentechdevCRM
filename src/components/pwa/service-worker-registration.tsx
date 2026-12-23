'use client';

import { useEffect } from 'react';

/**
 * Registers /sw.js (see public/sw.js for the caching rules — static
 * assets + offline fallback only, never API/auth data).
 *
 * Production only: a service worker in `next dev` would cache stale
 * chunks and make hot-reload debugging miserable. Registration waits
 * for window load so it never competes with first paint, and we poll
 * for updates hourly plus on tab refocus so long-lived CRM tabs pick
 * up new workers without a manual refresh. No forced reload on
 * controllerchange — the worker never serves cached HTML, so taking
 * over mid-session is invisible and must not interrupt inbox work.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;

    let registration: ServiceWorkerRegistration | null = null;
    let updateTimer: ReturnType<typeof setInterval> | null = null;

    const checkForUpdate = () => {
      registration?.update().catch(() => {
        // Offline or transient failure — the next check will retry.
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          registration = reg;
          updateTimer = setInterval(checkForUpdate, 60 * 60 * 1000);
          document.addEventListener('visibilitychange', onVisibilityChange);
        })
        .catch(() => {
          // PWA is progressive enhancement; the CRM works without it.
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }

    return () => {
      window.removeEventListener('load', register);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (updateTimer) clearInterval(updateTimer);
    };
  }, []);

  return null;
}
