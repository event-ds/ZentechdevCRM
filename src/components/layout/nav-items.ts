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
  /** false = do not prefetch heavy route JS until hover/tap. */
  prefetch?: boolean;
}

export const navItems: NavItem[] = [
  // Main group — channels + day-to-day, in locked order.
  {
    href: "/dashboard",
    labelKey: "dashboard",
    icon: LayoutDashboard,
    group: "main",
  },
  {
    href: "/inbox",
    labelKey: "whatsappInbox",
    mobileLabelKey: "whatsapp",
    icon: MessageSquare,
    group: "main",
  },
  {
    href: "/notifications",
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
