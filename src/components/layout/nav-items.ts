"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Camera,
  GitBranch,
  LayoutDashboard,
  Lock,
  Megaphone,
  MessageSquare,
  Radio,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";

/**
 * Single source of truth for shell navigation, shared by the desktop
 * sidebar and the mobile bottom nav / More sheet so the two surfaces
 * can never drift apart.
 *
 * Order (locked): Main group first — Dashboard, WhatsApp Inbox,
 * Notifications, Instagram, Meta Ads — then the remaining sections,
 * Settings last. The desktop sidebar renders the groups with subtle
 * headings; mobile pins Dashboard / WhatsApp / Instagram /
 * Notifications in the bottom bar and puts everything else (Meta Ads
 * first) behind More.
 *
 * Access model: the sidebar shows every client section to every
 * account role (owner / admin / agent / viewer) — there is no role
 * gating on nav visibility; capabilities are enforced inside each
 * page / by RLS. The mobile nav replicates that: no item here is
 * hidden by role.
 *
 * Exception — ZenDev: the internal team tools (Automations, Flows,
 * AI Agents) are NOT client nav items. They live behind the ZenDev
 * hub (/zendev), which is gated server-side by a team password
 * (zendev_session cookie; see /api/zendev/*). Clients only ever see
 * the single locked "ZenDev" row; unlocking reveals the hub links.
 * Do not re-add /automations, /flows or /agents here.
 */
export type NavGroup = "main" | "more" | "settings";

export interface NavItem {
  href: string;
  /** Key under the "Sidebar" i18n namespace. */
  labelKey: string;
  /** Shorter label for the mobile bottom bar, when labelKey is long. */
  mobileLabelKey?: string;
  icon: typeof LayoutDashboard;
  group: NavGroup;
  /**
   * When true, the nav row renders a small "Beta" chip after the label.
   * Purely informational — doesn't affect routing or access.
   */
  beta?: boolean;
  /**
   * Always false: <Link> viewport prefetch is disabled for every nav
   * row so mounting the shell never downloads several heavy route
   * bundles at once (sidebar + mobile nav are both mounted, one
   * CSS-hidden). Warming is controlled instead by
   * useSmartNavPrefetch below — intent (hover/focus/touchstart) for
   * every row, plus idle-staggered prefetch for the main tabs.
   */
  prefetch?: boolean;
}

export const navItems: NavItem[] = [
  // Main group — channels + day-to-day, in locked order.
  {
    href: "/dashboard", prefetch: false,
    labelKey: "dashboard",
    icon: LayoutDashboard,
    group: "main",
  },
  {
    href: "/inbox", prefetch: false,
    labelKey: "whatsappInbox",
    mobileLabelKey: "whatsapp",
    icon: MessageSquare,
    group: "main",
  },
  {
    href: "/notifications", prefetch: false,
    labelKey: "notifications",
    icon: Bell,
    group: "main",
  },
  {
    href: "/instagram", prefetch: false,
    labelKey: "instagram",
    icon: Camera,
    group: "main",
    beta: true,
  },
  {
    href: "/ads", prefetch: false,
    labelKey: "metaAds",
    icon: Megaphone,
    group: "main",
    beta: true,
  },
  // Remaining sections.
  { href: "/contacts", prefetch: false, labelKey: "contacts", icon: Users, group: "more" },
  { href: "/pipelines", prefetch: false, labelKey: "pipelines", icon: GitBranch, group: "more" },
  { href: "/broadcasts", prefetch: false, labelKey: "broadcasts", icon: Radio, group: "more" },
  // Plan 3 Studio OS — page itself plan-gates (lock screen for
  // Plan 1/2, data blocked by RLS); nav row stays discoverable as
  // the upgrade surface.
  { href: "/studio", prefetch: false, labelKey: "studio", icon: Sparkles, group: "more", beta: true },
  // ZenDev hub — password-gated internal tools (Automations / Flows /
  // AI Agents). Last in "more" so it sits directly above Settings in
  // both the sidebar and the mobile More sheet (Settings is appended
  // after the "more" group in both surfaces).
  { href: "/zendev", prefetch: false, labelKey: "zendev", icon: Lock, group: "more" },
];

export const bottomNavItems: NavItem[] = [
  {
    href: "/settings", prefetch: false,
    labelKey: "settings",
    icon: Settings,
    group: "settings",
  },
];

/** Sidebar groups in render order (Settings stays pinned last). */
export const navGroups: {
  group: NavGroup;
  headingKey: string | null;
  items: NavItem[];
}[] = [
  {
    group: "main",
    headingKey: "groupMain",
    items: navItems.filter((item) => item.group === "main"),
  },
  {
    group: "more",
    headingKey: "groupMore",
    items: navItems.filter((item) => item.group === "more"),
  },
  { group: "settings", headingKey: null, items: bottomNavItems },
];

/** The four thumb-reach destinations pinned in the mobile bottom bar. */
export const mobilePrimaryItems: NavItem[] = [
  "/dashboard",
  "/inbox",
  "/instagram",
  "/notifications",
].map((href) => navItems.find((item) => item.href === href)!);

/**
 * Everything else, shown in the mobile "More" sheet: Meta Ads first
 * and prominent, then the remaining sections, Settings last.
 */
export const mobileMoreItems: NavItem[] = [
  navItems.find((item) => item.href === "/ads")!,
  ...navItems.filter((item) => item.group === "more"),
  ...bottomNavItems,
];

export function isNavActive(pathname: string, href: string): boolean {
  // Exact section root or a nested path under it. (Query/tab
  // sub-routes like /settings?tab=profile keep pathname "/settings".)
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Smart navigation prefetch (speed shell).
 *
 * Why manual: the five main tabs are heavy (inbox thread UI,
 * dashboard charts, Instagram/Meta server pages). Default <Link>
 * viewport prefetch would pull several of them at shell mount,
 * competing with the current page; prefetch={false} alone made
 * instagram/ads cold on every first tap. Instead:
 *
 *  1. Intent — hover / keyboard focus / touchstart on any nav row
 *     prefetches that route immediately (touchstart fires ~100ms
 *     before click, enough to start the chunk + RSC fetch).
 *  2. Idle — after each navigation settles, the main tabs (minus
 *     the current one) are prefetched one at a time during idle
 *     slots, most-likely-next first, heavy instagram/ads last, so
 *     tab switches are warm without flooding the network. Skipped
 *     entirely on Save-Data / 2G connections; intent still works.
 *
 * router.prefetch payloads are cached for staleTimes.static (see
 * next.config.ts, 300s); the dedupe map timestamps each warm-up and
 * lets it expire after 4 minutes so a later idle pass / hover
 * re-warms before the cached payload goes stale. (The documented
 * onInvalidate callback needs a `kind` whose enum Next 16.4 does
 * not export publicly, so expiry is tracked here instead.) The map
 * is module-level because sidebar and mobile nav are both mounted
 * (one CSS-hidden) and must not double-prefetch.
 */
const PREFETCH_TTL_MS = 4 * 60 * 1000;
const prefetchedAt = new Map<string, number>();

type NavRouter = ReturnType<typeof useRouter>;

function isWarm(href: string): boolean {
  const at = prefetchedAt.get(href);
  return at !== undefined && Date.now() - at < PREFETCH_TTL_MS;
}

function prefetchNavHref(router: NavRouter, href: string): void {
  if (isWarm(href)) return;
  prefetchedAt.set(href, Date.now());
  router.prefetch(href);
}

/** Main tabs in idle-warm order: day-to-day first, heavy last. */
const IDLE_PREFETCH_ORDER = [
  "/inbox",
  "/dashboard",
  "/notifications",
  "/instagram",
  "/ads",
];

function idlePrefetchAllowed(): boolean {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (!connection) return true;
  if (connection.saveData) return false;
  return connection.effectiveType !== "2g" && connection.effectiveType !== "slow-2g";
}

export function useSmartNavPrefetch(pathname: string): {
  /** Spread onto a nav <Link> to prefetch on hover/focus/touch. */
  intentHandlers: (href: string) => {
    onMouseEnter: () => void;
    onFocus: () => void;
    onTouchStart: () => void;
  };
  /** Imperative warm-up (e.g. mobile "More" button -> /ads). */
  prefetchHref: (href: string) => void;
} {
  const router = useRouter();

  useEffect(() => {
    if (!idlePrefetchAllowed()) return;
    const queue = IDLE_PREFETCH_ORDER.filter(
      (href) => !isNavActive(pathname, href) && !isWarm(href)
    );
    if (queue.length === 0) return;

    let cancelled = false;
    let idleId: number | undefined;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const scheduleNext = (delayMs: number) => {
      if (cancelled || queue.length === 0) return;
      const run = () => {
        if (cancelled || document.hidden) return;
        const href = queue.shift();
        if (href) prefetchNavHref(router, href);
        // One route per idle slot, brief gap so each chunk/RSC
        // fetch gets the network to itself.
        scheduleNext(400);
      };
      // Minimum delay first (let the current page settle), then wait
      // for an idle slot, bounded so warming still happens on a
      // busy main thread.
      timerId = setTimeout(() => {
        if (typeof window.requestIdleCallback === "function") {
          idleId = window.requestIdleCallback(run, { timeout: 2000 });
        } else {
          run();
        }
      }, delayMs);
    };

    // Let the current page finish its own data/chunk work first.
    scheduleNext(1200);

    return () => {
      cancelled = true;
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, [pathname, router]);

  return {
    intentHandlers: (href: string) => {
      const warm = () => prefetchNavHref(router, href);
      return { onMouseEnter: warm, onFocus: warm, onTouchStart: warm };
    },
    prefetchHref: (href: string) => prefetchNavHref(router, href),
  };
}
