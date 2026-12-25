"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Ellipsis, LogOut, User } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { BrandLogo } from "@/components/brand-logo";
import { brand } from "@/lib/brand.config";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  isNavActive,
  mobileMoreItems,
  mobilePrimaryItems,
  useSmartNavPrefetch,
} from "@/components/layout/nav-items";

interface MobileBottomNavProps {
  totalUnread: number;
  unreadNotifications: number;
}

/**
 * Mobile primary navigation (below lg): Dashboard / WhatsApp /
 * Instagram / Notifications pinned in a bottom bar, everything else
 * behind "More", which opens a bottom sheet with Meta Ads first and
 * prominent, then Contacts / Pipelines / Broadcasts / Automations /
 * Flows / AI Agents, Settings last, plus Profile / Sign out — the
 * account actions that used to live in the hamburger drawer.
 *
 * The bar is rendered in normal flow at the foot of the shell's flex
 * column (not `position: fixed`): with the shell at h-dvh and only
 * <main> scrolling, it is visually pinned exactly like a native tab
 * bar, but page content — including the inbox composer — can never
 * be covered by it and no magic bottom padding is needed. It carries
 * the iOS home-indicator + landscape-notch safe-area insets itself.
 * Active tab = filled icon inside a soft pill with a bronze dot
 * under the label (WhatsApp/Instagram pattern); total bar height is
 * unchanged (min-h-14 + safe-area) so full-height pages whose height
 * math assumes it (inbox) keep lining up.
 */
export function MobileBottomNav({
  totalUnread,
  unreadNotifications,
}: MobileBottomNavProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { intentHandlers, prefetchHref } = useSmartNavPrefetch(pathname);
  const { signOut } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

  // Close the sheet whenever the route changes (link tap, back, etc.).
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setMoreOpen(false);
  }

  // "More" has no i18n key yet (messages/*.json are owned elsewhere);
  // fall back to English until Sidebar.more lands in all locales.
  const moreLabel = t.has("more" as never) ? t("more" as never) : "More";

  const moreActive = mobileMoreItems.some((item) =>
    isNavActive(pathname, item.href)
  );

  return (
    <>
      <nav
        aria-label={t("primaryNav")}
        className="border-border bg-card/95 shrink-0 touch-none select-none border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-[0_-8px_24px_rgb(11_15_13/0.08)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-5 px-1">
          {mobilePrimaryItems.map((item) => {
            const isActive = isNavActive(pathname, item.href);
            const badgeCount =
              item.href === "/inbox"
                ? totalUnread
                : item.href === "/notifications"
                  ? unreadNotifications
                  : 0;
            const showBadge = badgeCount > 0;
            return (
              <li key={item.href} className="min-w-0">
                <Link
                  prefetch={item.prefetch}
                  {...intentHandlers(item.href)}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group relative flex min-h-14 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] leading-[13px] font-medium transition-colors select-none",
                    "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-[-2px]",
                    isActive
                      ? "text-primary font-semibold"
                      : "text-muted-foreground active:bg-muted"
                  )}
                >
                  <span
                    className={cn(
                      "relative flex h-6 w-12 items-center justify-center rounded-full transition-[background-color,transform] duration-150 group-active:scale-90 motion-reduce:transition-none",
                      isActive && "bg-primary-soft-2"
                    )}
                  >
                    <item.icon
                      className="h-5 w-5"
                      aria-hidden
                      fill={isActive ? "currentColor" : "none"}
                      strokeWidth={isActive ? 2.2 : 2}
                    />
                    {showBadge && (
                      <span
                        aria-label={
                          item.href === "/notifications"
                            ? t("unreadNotifications", {
                                count: badgeCount,
                              })
                            : t("unreadConversations", {
                                count: badgeCount,
                              })
                        }
                        className="bg-primary text-primary-foreground absolute -top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[9px] font-bold"
                      >
                        {badgeCount > 9 ? "9+" : badgeCount}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate max-[380px]:text-[10px]">
                    {t((item.mobileLabelKey ?? item.labelKey) as never)}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "h-1 w-1 rounded-full bg-[#B08D57] transition-opacity duration-150",
                      isActive ? "opacity-100" : "opacity-0"
                    )}
                  />
                </Link>
              </li>
            );
          })}
          <li className="min-w-0">
            <button
              type="button"
              onMouseEnter={() => prefetchHref("/ads")}
              onTouchStart={() => prefetchHref("/ads")}
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-current={moreActive ? "page" : undefined}
              className={cn(
                "group relative flex min-h-14 w-full touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] leading-[13px] font-medium transition-colors select-none",
                "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-[-2px]",
                moreActive
                  ? "text-primary font-semibold"
                  : "text-muted-foreground active:bg-muted"
              )}
            >
              <span
                className={cn(
                  "relative flex h-6 w-12 items-center justify-center rounded-full transition-[background-color,transform] duration-150 group-active:scale-90 motion-reduce:transition-none",
                  (moreActive || moreOpen) && "bg-primary-soft-2"
                )}
              >
                <Ellipsis
                  className="h-5 w-5"
                  aria-hidden
                  strokeWidth={moreActive ? 2.6 : 2}
                />
              </span>
              <span className="max-w-full truncate">{moreLabel}</span>
              <span
                aria-hidden
                className={cn(
                  "h-1 w-1 rounded-full bg-[#B08D57] transition-opacity duration-150",
                  moreActive ? "opacity-100" : "opacity-0"
                )}
              />
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          side="bottom"
          className="border-border bg-popover text-popover-foreground max-h-[88dvh] gap-0 overflow-y-auto overscroll-contain rounded-t-3xl pt-2 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]"
        >
          {/* Drag-handle affordance */}
          <span
            aria-hidden
            className="bg-border mx-auto mb-2 h-1.5 w-10 shrink-0 rounded-full"
          />
          <SheetHeader className="p-0 pb-3">
            <SheetTitle className="flex items-center gap-2.5 text-left">
              <BrandLogo className="h-8 w-8 shrink-0" />
              <span className="min-w-0">
                <span className="font-heading block truncate text-base font-semibold">
                  {brand.name}
                </span>
                <span className="text-muted-foreground block text-xs font-normal">
                  {t("primaryNav")}
                </span>
              </span>
            </SheetTitle>
          </SheetHeader>

          <ul className="grid grid-cols-2 gap-2">
            {mobileMoreItems.map((item, index) => {
              const isActive = isNavActive(pathname, item.href);
              // Meta Ads leads the sheet, full-width and prominent.
              const prominent = index === 0;
              return (
                <li
                  key={item.href}
                  className={cn("min-w-0", prominent && "col-span-2")}
                >
                  <Link
                    prefetch={item.prefetch}
                    {...intentHandlers(item.href)}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex min-h-[4.5rem] flex-col justify-between gap-2 rounded-2xl border p-3 text-sm font-medium transition-colors",
                      "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
                      prominent &&
                        "min-h-16 flex-row items-center justify-start gap-3 border-[#B08D57]/50 bg-[#B08D57]/10",
                      isActive
                        ? "border-primary/40 bg-primary-soft text-foreground"
                        : "border-border bg-card text-foreground active:bg-muted"
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          "flex h-9 w-9 items-center justify-center rounded-lg",
                          isActive
                            ? "bg-primary text-primary-foreground"
                            : "bg-accent text-accent-foreground"
                        )}
                      >
                        <item.icon
                          className="h-4.5 w-4.5"
                          aria-hidden
                          fill={isActive ? "currentColor" : "none"}
                        />
                      </span>
                      {item.beta && (
                        <span
                          aria-label={t("beta")}
                          className="rounded-full border border-[#B08D57]/50 bg-[#B08D57]/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#8a6d3f] uppercase dark:text-[#D9C7A3]"
                        >
                          {t("beta")}
                        </span>
                      )}
                    </span>
                    <span className="truncate">
                      {t(item.labelKey as never)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="border-border mt-3 grid grid-cols-2 gap-2 border-t pt-3">
            <Link
              prefetch={false}
              {...intentHandlers("/settings")}
              href="/settings?tab=profile"
              onClick={() => setMoreOpen(false)}
              className="text-foreground active:bg-muted focus-visible:outline-ring flex min-h-12 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <User className="text-muted-foreground h-4.5 w-4.5" aria-hidden />
              {t("menuProfile")}
            </Link>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                void signOut();
              }}
              className="text-foreground active:bg-muted focus-visible:outline-ring flex min-h-12 items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <LogOut
                className="text-muted-foreground h-4.5 w-4.5"
                aria-hidden
              />
              {t("menuSignOut")}
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
