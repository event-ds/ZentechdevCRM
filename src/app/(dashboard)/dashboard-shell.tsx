"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";
import { HelpChatbot } from "@/components/help/help-chatbot";

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

/**
 * Loading skeleton that mirrors the real shell geometry (sidebar on
 * lg+, top app bar, content cards, mobile bottom bar) so the handoff
 * from the PWA splash → skeleton → content doesn't jump. Shimmer is
 * defined in globals.css (.skeleton) and disabled under
 * prefers-reduced-motion.
 */
function DashboardSkeleton() {
  const t = useTranslations("DashboardShell");
  return (
    <div
      className="bg-background fixed inset-0 flex h-dvh overflow-hidden"
      role="status"
      aria-label={t("loading")}
    >
      <div className="border-sidebar-border bg-sidebar hidden w-60 shrink-0 flex-col gap-2 border-r p-3 lg:flex xl:w-64">
        <div className="skeleton mb-4 h-9 w-36 rounded-lg" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="skeleton h-11 rounded-xl" />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="shell-topbar border-border bg-card/80 flex min-h-14 shrink-0 items-center gap-3 border-b px-3 pt-[env(safe-area-inset-top)] sm:px-4 lg:min-h-16 lg:px-6">
          <div className="skeleton h-9 w-9 rounded-lg lg:hidden" />
          <div className="skeleton h-5 w-32 rounded-md" />
          <div className="skeleton ml-auto h-9 w-9 rounded-full" />
        </div>
        <div className="flex-1 overflow-hidden p-4 sm:p-6">
          <div className="skeleton mb-4 h-7 w-48 max-w-full rounded-md" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="border-border bg-card rounded-2xl border p-4"
              >
                <div className="skeleton mb-3 h-4 w-24 rounded" />
                <div className="skeleton h-8 w-16 rounded" />
              </div>
            ))}
          </div>
          <div className="skeleton mt-4 h-56 rounded-2xl" />
        </div>
        <div className="border-border bg-card shrink-0 border-t pb-[env(safe-area-inset-bottom)] lg:hidden">
          <div className="grid grid-cols-5 px-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="flex min-h-14 flex-col items-center justify-center gap-1.5"
              >
                <div className="skeleton h-5 w-5 rounded" />
                <div className="skeleton h-2.5 w-10 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <span className="sr-only">{t("loading")}</span>
    </div>
  );
}

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  if (loading) return <DashboardSkeleton />;
  if (!user) return null;
  return <DashboardShellContent>{children}</DashboardShellContent>;
}

function DashboardShellContent({ children }: { children: React.ReactNode }) {
  // Unread counts are lifted here so the sidebar and mobile bottom
  // nav share one realtime subscription each instead of duplicating.
  // Mounted only post-auth, matching the old Sidebar-only behaviour.
  const totalUnread = useTotalUnread();
  const unreadNotifications = useUnreadNotifications();
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);

  // Native-app feel: a tab/section change starts at the top. <main>
  // is the scroll container (not the window), so Next's own scroll
  // restoration never fires for it and the previous page's offset
  // would leak into the next. Mobile/tablet only — desktop scroll
  // behaviour is left exactly as it was.
  useEffect(() => {
    if (window.innerWidth < 1024) {
      mainRef.current?.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [pathname]);

  return (
    // h-dvh (not h-screen) so iOS Safari's collapsing URL bar doesn't
    // clip the bottom nav; min-w-0 + overflow-x-clip keep 360–430px
    // viewports free of horizontal scroll from shell chrome.
    <div className="bg-background fixed inset-0 flex h-dvh overflow-hidden">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      <PresenceHeartbeat />
      {/* Desktop alerts for new customer messages (opt-in via Settings →
          Your profile). Headless — renders nothing. */}
      <BrowserNotificationsListener />
      <HelpChatbot />
      <Sidebar
        totalUnread={totalUnread}
        unreadNotifications={unreadNotifications}
      />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header unreadNotifications={unreadNotifications} />
        {/* Thinner horizontal padding on mobile so cards have room to
            breathe. The bottom nav sits in flow below <main>, so it
            can never cover content; the extra bottom padding is just
            breathing room at the end of scroll. */}
        <main
          ref={mainRef}
          className="shell-main min-w-0 flex-1 overflow-x-clip overflow-y-auto overscroll-none px-4 pt-4 pb-6 sm:px-6 sm:pt-6 lg:pb-8"
        >
          {/* Above every page: writes are being rejected and here's why.
              Renders nothing unless the account/role failed to resolve. */}
          <AccountAccessAlert />
          {/* Keyed by pathname so each section change replays the
              mobile slide/fade (.page-transition in globals.css,
              <lg only, reduced-motion safe). Natural height — no
              h-full — so sticky children and full-height pages
              (inbox negative margins) keep their geometry. */}
          <div key={pathname} className="page-transition min-w-0">
            {children}
          </div>
        </main>
        <MobileBottomNav
          totalUnread={totalUnread}
          unreadNotifications={unreadNotifications}
        />
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </AuthProvider>
  );
}
