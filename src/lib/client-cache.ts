// ============================================================
// Client-side stale-while-revalidate cache (module-level).
//
// Purpose: switching away from a dashboard page and back should
// paint the last-seen data instantly instead of a skeleton /
// spinner, while a background refetch refreshes it. The cache
// lives only in JS memory for the lifetime of the tab's SPA
// session — nothing is persisted to localStorage, so a hard
// reload always starts cold and no account data survives a
// reload on a shared device.
//
// Keys MUST be account-scoped by the caller (e.g.
// `dashboard:overview:<accountId>:<range>`) so signing out and
// in as a different account in the same tab can never surface
// the previous account's data. Callers that don't yet know the
// account id should skip the cache rather than use a shared key.
//
// Freshness model:
//   - age <= ttlMs        -> fresh; caller may skip refetching
//   - ttlMs < age <= maxAgeMs -> stale; show it, refetch behind it
//   - age > maxAgeMs      -> treated as a miss (and evicted), so
//                            very old data is never painted
// ============================================================

export interface CachedValue<T> {
  data: T;
  /** Epoch ms when the value was stored. */
  storedAt: number;
  /** Age of the value at read time, in ms. */
  ageMs: number;
  /** True when ageMs <= the ttlMs passed to getCached. */
  fresh: boolean;
}

interface Entry {
  data: unknown;
  storedAt: number;
}

/** Default freshness window: data younger than this need not refetch. */
export const DEFAULT_CACHE_TTL_MS = 60_000;

/** Default hard expiry: older entries are never returned. */
export const DEFAULT_CACHE_MAX_AGE_MS = 30 * 60_000;

/** Bound memory: evict least-recently-stored entries beyond this. */
const MAX_ENTRIES = 64;

const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * Read a cached value. Returns undefined on a miss or when the
 * entry is older than `maxAgeMs`. A stale-but-usable entry is
 * returned with `fresh: false` — render it, then revalidate.
 */
export function getCached<T>(
  key: string,
  ttlMs: number = DEFAULT_CACHE_TTL_MS,
  maxAgeMs: number = DEFAULT_CACHE_MAX_AGE_MS
): CachedValue<T> | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  const ageMs = Date.now() - entry.storedAt;
  if (ageMs > maxAgeMs) {
    store.delete(key);
    return undefined;
  }
  return {
    data: entry.data as T,
    storedAt: entry.storedAt,
    ageMs,
    fresh: ageMs <= ttlMs,
  };
}

/** Store a value, marking it fresh as of now. */
export function setCached<T>(key: string, data: T): void {
  // Re-insert so Map order reflects recency for eviction below.
  store.delete(key);
  store.set(key, { data, storedAt: Date.now() });
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

/** Drop one entry (exact key), e.g. after a mutation invalidates it. */
export function deleteCached(key: string): void {
  store.delete(key);
}

/** Drop every entry. Intended for sign-out / account switch. */
export function clearClientCache(): void {
  store.clear();
  inflight.clear();
}

/**
 * Run `fetcher`, store its result under `key`, and return it.
 * Concurrent calls for the same key share one in-flight promise,
 * so a mount fetch + poll tick + realtime debounce landing in the
 * same moment collapse into a single network round-trip. A failed
 * fetch leaves any existing (stale) entry untouched and rethrows,
 * so callers keep showing the stale value on error.
 */
export function revalidateCached<T>(
  key: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = fetcher()
    .then((data) => {
      setCached(key, data);
      return data;
    })
    .finally(() => {
      // Only clear if nobody replaced us meanwhile.
      if (inflight.get(key) === promise) inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}
