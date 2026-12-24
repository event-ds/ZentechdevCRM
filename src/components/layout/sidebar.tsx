"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import {
  Crown,
  LogOut,
  Settings,
  Shield,
  User,
  UserCog,
  UsersRound,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";
import { BrandLogo } from "@/components/brand-logo";
import { brand } from "@/lib/brand.config";
import {
  isNavActive,
  navGroups,
  useSmartNavPrefetch,
  type NavItem,
} from "@/components/layout/nav-items";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
// The sidebar surface is Obsidian in both modes, so chip colours are
// picked for a dark ground (Bronze / Sage / Sand from the brand).
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Bronze: scarce, immutable, "the boss" — gets visual emphasis.
    className: "border-[#B08D57]/50 bg-[#B08D57]/15 text-[#D9C7A3]",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Sage: significant but not as scarce as owner.
    className: "border-[#8CA98C]/40 bg-[#8CA98C]/15 text-[#B9CFB9]",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral: the operational default.
    className: "border-white/15 bg-white/5 text-[#FFFAF0]",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Quieter: read-only role.
    className: "border-white/10 bg-transparent text-[#FFFAF0]/60",
  },
};

interface SidebarProps {
  /**
   * @deprecated The mobile hamburger drawer was replaced by the
   * bottom nav + More sheet; the sidebar is desktop-only (lg+).
   * Props are kept so existing callers keep compiling.
   */
  open?: boolean;
  onClose?: () => void;
  totalUnread?: number;
  unreadNotifications?: number;
}

export function Sidebar({
  totalUnread = 0,
  unreadNotifications = 0,
}: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { intentHandlers } = useSmartNavPrefetch(pathname);
  const { profile, profileLoading, account, accountRole, signOut } = useAuth();
  // Only surface the account-name strip when it actually carries
  // information. A solo user's personal account is named after them
  // (the 017 signup trigger seeds it from `full_name`), so showing it
  // here would just duplicate the user name in the footer below. Once
  // the account is renamed or the user joins a shared account, the
  // name diverges and the strip becomes meaningful — that's the signal
  // we gate on. Wait for the profile fetch to settle first, otherwise
  // the strip flashes in once the row resolves (a layout jump).
  const showAccountStrip =
    !profileLoading && !!account?.name && account.name !== profile?.full_name;

  const renderItem = (item: NavItem) => {
    const isActive = isNavActive(pathname, item.href);
    const showUnreadDot =
      item.href === "/inbox" && totalUnread > 0 && !isActive;
    // Unlike the inbox dot, the notifications count stays visible
    // even while the page is active — it reflects unread state
    // (cleared by marking notifications read), not "currently
    // viewing this section".
    const showNotificationBadge =
      item.href === "/notifications" && unreadNotifications > 0;

    return (
      <li key={item.href}>
        <Link
          prefetch={item.prefetch}
          {...intentHandlers(item.href)}
          href={item.href}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57]",
            isActive
              ? "bg-[#1F2A1F] text-[#FFFAF0] shadow-[inset_0_0_0_1px_rgb(176_141_87/0.35)]"
              : "text-[#FFFAF0]/65 hover:bg-white/5 hover:text-[#FFFAF0]"
          )}
        >
          {isActive && (
            <span
              aria-hidden
              className="absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-full bg-[#B08D57]"
            />
          )}
          <item.icon
            aria-hidden
            className={cn(
              "h-4.5 w-4.5 shrink-0",
              isActive ? "text-[#D9C7A3]" : "text-[#8CA98C]"
            )}
          />
          <span className="min-w-0 flex-1 truncate">
            {t(item.labelKey as never)}
          </span>
          {item.beta && (
            <span
              aria-label={t("beta")}
              className="rounded-full border border-[#B08D57]/50 bg-[#B08D57]/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#D9C7A3] uppercase"
            >
              {t("beta")}
            </span>
          )}
          {showUnreadDot && (
            <span
              aria-label={t("unreadConversations", { count: totalUnread })}
              className="relative flex h-2 w-2 shrink-0"
            >
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#8CA98C] opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#8CA98C]" />
            </span>
          )}
          {showNotificationBadge && (
            <span
              aria-label={t("unreadNotifications", {
                count: unreadNotifications,
              })}
              className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#B08D57] px-1 text-[10px] font-semibold text-[#0B0F0D]"
            >
              {unreadNotifications > 9 ? "9+" : unreadNotifications}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <aside
      className="border-sidebar-border bg-sidebar text-sidebar-foreground hidden w-60 shrink-0 flex-col border-r lg:flex xl:w-64"
      aria-label={t("primaryNav")}
    >
      {/* Logo row */}
      <div className="border-sidebar-border flex h-16 shrink-0 items-center gap-2.5 border-b px-4">
        <Link
          prefetch={false}
          {...intentHandlers("/dashboard")}
          href="/dashboard"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57]"
        >
          <BrandLogo className="h-9 w-9 shrink-0 ring-1 ring-[#B08D57]/40" />
          <span className="font-heading min-w-0 truncate text-[15px] font-semibold tracking-tight text-[#FFFAF0]">
            {brand.name}
          </span>
        </Link>
      </div>

      {/* Main navigation: Main group (Dashboard / WhatsApp Inbox /
          Notifications / Instagram / Meta Ads), then the rest,
          Settings last — order lives in nav-items.ts. */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {navGroups.map(({ group, headingKey, items }, index) => (
          <div key={group}>
            {index > 0 && (
              <div className="border-sidebar-border my-4 border-t" />
            )}
            {headingKey && (
              <p className="px-3 pt-1 pb-2 text-[10px] font-semibold tracking-[0.14em] text-[#8CA98C]/80 uppercase">
                {t(headingKey as never)}
              </p>
            )}
            <ul className="flex flex-col gap-1">{items.map(renderItem)}</ul>
          </div>
        ))}
      </nav>

      {/* User section */}
      <div className="border-sidebar-border shrink-0 border-t p-3">
        {showAccountStrip && account?.name ? (
          <div className="mb-2 flex items-center gap-2 px-3 text-xs text-[#FFFAF0]/60">
            <UsersRound className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate" title={account.name}>
              {account.name}
            </span>
            {accountRole
              ? (() => {
                  const meta = ROLE_CHIP[accountRole];
                  const Icon = meta.icon;
                  return (
                    <span
                      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium tracking-wider uppercase ${meta.className}`}
                    >
                      <Icon className="size-3" aria-hidden />
                      {t(meta.labelKey as never)}
                    </span>
                  );
                })()
              : null}
          </div>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57] data-popup-open:bg-white/5">
            <Avatar className="size-8 shrink-0">
              {profile?.avatar_url ? (
                <AvatarImage
                  src={profile.avatar_url}
                  alt={profile.full_name ?? t("defaultAvatar")}
                />
              ) : null}
              <AvatarFallback className="bg-[#1F2A1F] text-sm font-medium text-[#D9C7A3]">
                {profile?.full_name?.charAt(0)?.toUpperCase() ??
                  profile?.email?.charAt(0)?.toUpperCase() ??
                  "U"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-[#FFFAF0]">
                {profile?.full_name ?? t("defaultUser")}
              </p>
              <p className="truncate text-xs text-[#FFFAF0]/55">
                {profile?.email ?? ""}
              </p>
            </div>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            side="top"
            sideOffset={6}
            className="bg-popover text-popover-foreground ring-border min-w-56"
          >
            <DropdownMenuItem
              render={
                <Link
                  prefetch={false}
                  {...intentHandlers("/settings")}
                  href="/settings?tab=profile"
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <User className="size-4" />
              {t("menuProfile")}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <Link
                  prefetch={false}
                  {...intentHandlers("/settings")}
                  href="/settings?tab=whatsapp"
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <Settings className="size-4" />
              {t("menuSettings")}
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              onClick={signOut}
              className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <LogOut className="size-4" />
              {t("menuSignOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
