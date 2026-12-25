"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Bell,
  LogOut,
  Search,
  Settings as SettingsIcon,
  User,
} from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { BrandLogo } from "@/components/brand-logo";
import { brand } from "@/lib/brand.config";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ModeToggle } from "@/components/layout/mode-toggle";

// Page titles live in the "Header" namespace; Flows / AI Agents /
// Meta Ads only exist under "Sidebar" so far, so those three resolve
// from there instead of falling back to "Dashboard" (the old bug).
const pageTitles: Record<string, { ns: "Header" | "Sidebar"; key: string }> = {
  "/dashboard": { ns: "Header", key: "dashboard" },
  "/inbox": { ns: "Header", key: "inbox" },
  "/notifications": { ns: "Header", key: "notifications" },
  "/contacts": { ns: "Header", key: "contacts" },
  "/pipelines": { ns: "Header", key: "pipelines" },
  "/broadcasts": { ns: "Header", key: "broadcasts" },
  "/automations": { ns: "Header", key: "automations" },
  "/flows": { ns: "Sidebar", key: "flows" },
  "/agents": { ns: "Sidebar", key: "aiAgents" },
  "/ads": { ns: "Sidebar", key: "metaAds" },
  "/instagram": { ns: "Sidebar", key: "instagram" },
  "/zendev": { ns: "Sidebar", key: "zendev" },
  "/settings": { ns: "Header", key: "settings" },
};

function getPageTitle(pathname: string) {
  if (pageTitles[pathname]) return pageTitles[pathname];
  const match = Object.entries(pageTitles).find(([path]) =>
    pathname.startsWith(`${path}/`)
  );
  return match ? match[1] : pageTitles["/dashboard"];
}

interface HeaderProps {
  /**
   * @deprecated The mobile hamburger drawer was replaced by the
   * bottom nav + More sheet. Kept so existing callers keep compiling.
   */
  onOpenSidebar?: () => void;
  /** Unread count for the mobile top-bar bell badge (shell-owned). */
  unreadNotifications?: number;
}

export function Header({ unreadNotifications = 0 }: HeaderProps = {}) {
  const t = useTranslations("Header");
  const tSidebar = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const title = getPageTitle(pathname);
  const titleText =
    title.ns === "Header"
      ? t(title.key as never)
      : tSidebar(title.key as never);

  // No Header.search i18n key yet (messages/*.json are owned
  // elsewhere); fall back to English until it lands in all locales.
  const searchLabel = t.has("search" as never)
    ? t("search" as never)
    : "Search contacts";

  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    "U";

  return (
    <header className="shell-topbar border-border touch-none bg-card/80 flex min-h-14 shrink-0 items-center justify-between gap-2 border-b px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:px-4 lg:min-h-16 lg:px-6">
      {/* Mobile top app bar: brand mark + name, page title beneath.
          Desktop: the sidebar carries the brand, so title only. */}
      <div className="flex min-w-0 items-center gap-2.5">
        <Link
          href="/dashboard"
          aria-label={brand.name}
          className="focus-visible:outline-ring flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 lg:hidden"
        >
          <BrandLogo className="h-9 w-9 ring-1 ring-[#B08D57]/40" />
        </Link>
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold tracking-[0.08em] text-[#8a6d3f] uppercase lg:hidden dark:text-[#D9C7A3]">
            {brand.shortName}
          </p>
          <h1 className="font-heading text-foreground truncate text-base leading-tight font-semibold sm:text-lg">
            {titleText}
          </h1>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {/* Mobile top-bar actions (native-app pattern): search jumps
            to Contacts, whose search field is the CRM's people
            search; bell opens Notifications with the unread badge.
            Desktop keeps the sidebar for both, so these are <lg. */}
        <Link
          href="/contacts"
          aria-label={searchLabel}
          className="text-muted-foreground active:bg-muted focus-visible:outline-ring flex h-11 w-11 touch-manipulation items-center justify-center rounded-full transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 lg:hidden"
        >
          <Search className="h-5 w-5" aria-hidden />
        </Link>
        <Link
          href="/notifications"
          aria-label={
            unreadNotifications > 0
              ? `${t("notifications")} — ${tSidebar("unreadNotifications", { count: unreadNotifications })}`
              : t("notifications")
          }
          aria-current={pathname === "/notifications" ? "page" : undefined}
          className="text-muted-foreground active:bg-muted focus-visible:outline-ring relative flex h-11 w-11 touch-manipulation items-center justify-center rounded-full transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 lg:hidden"
        >
          <Bell
            className="h-5 w-5"
            aria-hidden
            fill={pathname === "/notifications" ? "currentColor" : "none"}
          />
          {unreadNotifications > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B08D57] px-0.5 text-[9px] font-bold text-[#0B0F0D]"
            >
              {unreadNotifications > 9 ? "9+" : unreadNotifications}
            </span>
          )}
        </Link>
        {/* Slim phone bar: mode toggle lives in Settings → Appearance
            below md; it returns on tablet/desktop unchanged. */}
        <ModeToggle className="max-md:hidden" />

        <DropdownMenu>
          <DropdownMenuTrigger
            className="hover:bg-muted focus-visible:outline-ring data-popup-open:bg-muted flex min-h-11 min-w-11 items-center justify-center gap-2.5 rounded-xl px-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:justify-start sm:pr-3"
            aria-label={t("openAccountMenu")}
          >
            <Avatar className="size-8 shrink-0">
              {profile?.avatar_url ? (
                <AvatarImage
                  src={profile.avatar_url}
                  alt={profile.full_name ?? t("defaultAvatar")}
                />
              ) : null}
              <AvatarFallback className="bg-primary-soft text-primary text-sm font-medium">
                {initial}
              </AvatarFallback>
            </Avatar>
            <span className="text-foreground hidden max-w-40 truncate text-sm font-medium lg:inline">
              {profile?.full_name ?? t("defaultUser")}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="bg-popover text-popover-foreground ring-border min-w-56"
          >
            <div className="px-2 py-1.5">
              <p className="text-foreground truncate text-sm font-medium">
                {profile?.full_name ?? t("defaultUser")}
              </p>
              <p className="text-muted-foreground truncate text-xs">
                {profile?.email ?? ""}
              </p>
            </div>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              render={
                <Link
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
                  href="/settings?tab=whatsapp"
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <SettingsIcon className="size-4" />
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
    </header>
  );
}
