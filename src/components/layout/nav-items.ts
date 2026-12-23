import {
  Bell,
  Bot,
  Camera,
  GitBranch,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Radio,
  Settings,
  Users,
  Workflow,
  Zap,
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
 * Access model: exactly as before this refactor, the sidebar shows
 * every section to every account role (owner / admin / agent /
 * viewer) — there is no role gating on nav visibility; capabilities
 * are enforced inside each page / by RLS. The mobile nav replicates
 * that: no item here is hidden by role. If role-gated nav is ever
 * introduced, gate it here once and both surfaces inherit it.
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
    href: "/instagram",
    labelKey: "instagram",
    icon: Camera,
    group: "main",
    beta: true,
  },
  {
    href: "/ads",
    labelKey: "metaAds",
    icon: Megaphone,
    group: "main",
    beta: true,
  },
  // Remaining sections.
  { href: "/contacts", labelKey: "contacts", icon: Users, group: "more" },
  { href: "/pipelines", labelKey: "pipelines", icon: GitBranch, group: "more" },
  { href: "/broadcasts", labelKey: "broadcasts", icon: Radio, group: "more" },
  { href: "/automations", labelKey: "automations", icon: Zap, group: "more" },
  {
    href: "/flows",
    labelKey: "flows",
    icon: Workflow,
    group: "more",
    beta: true,
  },
  { href: "/agents", labelKey: "aiAgents", icon: Bot, group: "more" },
];

export const bottomNavItems: NavItem[] = [
  {
    href: "/settings",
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
