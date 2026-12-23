/**
 * ZenTechDev CRM service worker.
 *
 * Goal: installable PWA + fast static assets + a friendly offline page.
 * Explicit NON-goal: offline CRM data. This app holds authenticated
 * WhatsApp conversations, so the rules below are deliberately strict:
 *
 *   NEVER cached, never even intercepted:
 *     - /api/**            (all API responses, webhooks included)
 *     - /auth/**           (Supabase auth callback / code exchange)
 *     - RSC / prefetch     (?_rsc=…, RSC header — authenticated page data)
 *     - non-GET requests   (mutations, Server Actions)
 *     - cross-origin       (Supabase, Meta, CDNs — untouched)
 *     - requests carrying an Authorization header
 *
 *   Navigations (HTML): network-first, response is NEVER stored
 *     (pages are authenticated). Only when the network fails do we
 *     serve the precached public /offline page.
 *
 *   Cache-first: content-hashed build assets under /_next/static/
 *     (JS/CSS/self-hosted fonts — immutable by URL).
 *
 *   Stale-while-revalidate: unhashed brand assets under /brand/ plus
 *     the manifest and favicon, so regenerated icons propagate on the
 *     next load instead of being pinned forever.
 *
 * Bump VERSION whenever this file's caching behaviour changes; old
 * caches are deleted on activate. skipWaiting + clients.claim are safe
 * here precisely because no HTML or data is ever served from cache —
 * a new worker can never hand a tab a stale app shell.
 */

const VERSION = 'v1';
const STATIC_CACHE = `zentechdev-static-${VERSION}`;
const RUNTIME_CACHE = `zentechdev-runtime-${VERSION}`;
const KNOWN_CACHES = [STATIC_CACHE, RUNTIME_CACHE];

const OFFLINE_URL = '/offline';

// Public, unauthenticated shell pieces precached at install so the
// offline page renders even if the very first visit goes offline.
// Each entry is best-effort: one 404 must not fail the whole install.
const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/brand/icon-192.png',
  '/brand/icon-512.png',
  '/brand/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          const response = await fetch(url, { cache: 'reload' });
          if (isCacheable(response)) await cache.put(url, response);
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !KNOWN_CACHES.includes(key))
          .map((key) => caches.delete(key))
      );
      // Faster network-first navigations where supported.
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {
          // Navigation preload is an optimisation only.
        }
      }
      await self.clients.claim();
    })()
  );
});

// Lets a future "update available" UI force-activate a waiting worker.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isCacheable(response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const cacheControl = response.headers.get('cache-control') || '';
  return !/no-store|private/i.test(cacheControl);
}

function isNeverCache(url, request) {
  return (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/auth/') ||
    url.searchParams.has('_rsc') ||
    request.headers.has('rsc') ||
    request.headers.has('next-router-state-tree') ||
    request.headers.has('authorization')
  );
}

function isHashedStatic(url) {
  // Next.js build output: JS, CSS and self-hosted fonts. Filenames are
  // content-hashed, so a cached copy can never go stale.
  return url.pathname.startsWith('/_next/static/');
}

function isBrandAsset(url) {
  return (
    url.pathname.startsWith('/brand/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/favicon.ico'
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) {
    // Clone before returning: a response body can only be read once.
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (isCacheable(response)) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  if (cached) {
    // Refresh in the background; serve the cached copy immediately.
    event.waitUntil(network);
    return cached;
  }
  const response = await network;
  if (response) return response;
  throw new Error(`Offline and not cached: ${request.url}`);
}

async function networkFirstNavigation(request, event) {
  try {
    // Prefer the preload response when the browser started one.
    const preload = event.preloadResponse ? await event.preloadResponse : null;
    if (preload) return preload;
    return await fetch(request);
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    const offline = await cache.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response('You are offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isNeverCache(url, request)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request, event));
    return;
  }
  if (isHashedStatic(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (isBrandAsset(url)) {
    event.respondWith(staleWhileRevalidate(request, event));
    return;
  }
  // Everything else (page data, images, …) goes straight to network.
});
