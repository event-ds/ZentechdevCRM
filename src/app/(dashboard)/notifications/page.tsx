"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { notificationsAccountFilter } from "@/lib/notifications/unread-count";
import type { Notification } from "@/types";
import { Bell, CheckCheck, Loader2, UserPlus } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { notificationText } from "@/lib/notifications/notification-text";

// Icon per notification type. Only one type exists today
// (conversation_assigned) but this keeps future types a one-line add.
const TYPE_ICON: Record<Notification["type"], typeof Bell> = {
  conversation_assigned: UserPlus,
  support_ticket: Bell,
};

export default function NotificationsPage() {
  const t = useTranslations("Notifications");
  const dateLocale = getDateLocale(useLocale());
  const router = useRouter();
  const { accountId } = useAuth();
  const [notifications, setNotifications] = useState<Notification[] | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [actorNames, setActorNames] = useState<Record<string, string>>({});
  const [contactNames, setContactNames] = useState<Record<string, string>>({});
  const [markingAll, setMarkingAll] = useState(false);
  // Mirrors of the name maps so realtime inserts can skip resolving
  // names that are already known without stale-closure checks.
  const actorNamesRef = useRef<Record<string, string>>({});
  const contactNamesRef = useRef<Record<string, string>>({});

  // The database stores English notification copy. Resolve the structured
  // references so the UI can translate it while preserving people's names.
  // Only ids not already resolved are fetched, so a realtime insert
  // costs at most two tiny lookups instead of a full list refetch.
  const resolveNames = useCallback(
    async (rows: Notification[]) => {
      if (!accountId) return;
      const actorIds = [
        ...new Set(
          rows.flatMap((row) =>
            row.actor_user_id && !(row.actor_user_id in actorNamesRef.current)
              ? [row.actor_user_id]
              : [],
          ),
        ),
      ];
      const contactIds = [
        ...new Set(
          rows.flatMap((row) =>
            row.contact_id && !(row.contact_id in contactNamesRef.current)
              ? [row.contact_id]
              : [],
          ),
        ),
      ];
      if (!actorIds.length && !contactIds.length) return;
      const supabase = createClient();
      const [actors, contacts] = await Promise.all([
        actorIds.length
          ? supabase.from("profiles").select("user_id, full_name").eq("account_id", accountId).in("user_id", actorIds)
          : Promise.resolve({ data: [] }),
        contactIds.length
          ? supabase.from("contacts").select("id, name, phone").eq("account_id", accountId).in("id", contactIds)
          : Promise.resolve({ data: [] }),
      ]);
      if (actors.data?.length) {
        actorNamesRef.current = {
          ...actorNamesRef.current,
          ...Object.fromEntries(actors.data.map((row) => [row.user_id, row.full_name?.trim() || ""])),
        };
        setActorNames(actorNamesRef.current);
      }
      if (contacts.data?.length) {
        contactNamesRef.current = {
          ...contactNamesRef.current,
          ...Object.fromEntries(contacts.data.map((row) => [row.id, row.name?.trim() || row.phone || ""])),
        };
        setContactNames(contactNamesRef.current);
      }
    },
    [accountId],
  );

  const load = useCallback(async () => {
    if (!accountId) return;
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from("notifications")
      .select(
        "id, account_id, user_id, type, conversation_id, contact_id, actor_user_id, title, body, read_at, created_at",
      )
      .eq("account_id", accountId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (fetchErr) {
      setError(fetchErr.message);
      return;
    }
    const rows = (data ?? []) as Notification[];
    // Explicit (re)load refreshes names; realtime inserts reuse them.
    actorNamesRef.current = {};
    contactNamesRef.current = {};
    await resolveNames(rows);
    setError(null);
    setNotifications(rows);
  }, [accountId, resolveNames]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Realtime — new assignments appear without a refresh, and a
  // "mark all read" fired from another tab/device stays in sync here.
  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`notifications-page:${accountId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: notificationsAccountFilter(accountId),
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as Notification;
            setNotifications((prev) => {
              if (!prev) return [row];
              if (prev.some((n) => n.id === row.id)) return prev;
              return [row, ...prev].slice(0, 50);
            });
            // Row is already prepended — only resolve its actor/contact
            // names if unknown, no full list refetch.
            void resolveNames([row]);
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as Notification;
            setNotifications((prev) =>
              prev?.map((n) => (n.id === row.id ? { ...n, ...row } : n)) ??
              prev,
            );
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as Partial<Notification>;
            setNotifications(
              (prev) => prev?.filter((n) => n.id !== oldRow.id) ?? prev,
            );
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [accountId, resolveNames]);

  const markRead = useCallback(
    async (id: string) => {
      // Optimistic — the row is already visually "read" by the time the
      // request lands, so the UI doesn't wait on the round-trip.
      setNotifications(
        (prev) =>
          prev?.map((n) =>
            n.id === id && !n.read_at
              ? { ...n, read_at: new Date().toISOString() }
              : n,
          ) ?? prev,
      );
      const supabase = createClient();
      const { error: updateErr } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id)
        .is("read_at", null);
      if (updateErr) {
        toast.error(t("markReadFailed"));
        load();
      }
    },
    [load, t],
  );

  const handleClick = useCallback(
    (n: Notification) => {
      if (!n.read_at) markRead(n.id);
      if (n.conversation_id) {
        router.push(`/inbox?c=${n.conversation_id}`);
      }
    },
    [markRead, router],
  );

  const unreadIds = notifications?.filter((n) => !n.read_at).map((n) => n.id) ?? [];

  const markAllRead = useCallback(async () => {
    if (unreadIds.length === 0 || !accountId) return;
    setMarkingAll(true);
    const now = new Date().toISOString();
    setNotifications(
      (prev) => prev?.map((n) => (n.read_at ? n : { ...n, read_at: now })) ?? prev,
    );
    const supabase = createClient();
    const { error: updateErr } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("account_id", accountId)
      .is("read_at", null);
    setMarkingAll(false);
    if (updateErr) {
      toast.error(t("markAllFailed"));
      load();
    }
  }, [unreadIds.length, accountId, load, t]);

  if (error) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-destructive">{error}</p>
        <Button variant="outline" onClick={() => window.location.reload()}>
          {t("retry")}
        </Button>
      </div>
    );
  }

  if (notifications === null) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-md:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground max-md:text-[26px]">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={unreadIds.length === 0 || markingAll}
          onClick={markAllRead}
          className="max-md:rounded-full"
        >
          {markingAll ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCheck className="h-4 w-4" />
          )}
          {t("markAllRead")}
        </Button>
      </div>

      {notifications.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 max-md:rounded-2xl">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 max-md:rounded-full max-md:ring-2 max-md:ring-brand-bronze/40">
            <Bell className="h-6 w-6 text-primary" />
          </div>
          <p className="mt-3 text-sm font-medium text-foreground">
            {t("emptyTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("emptyDesc")}
          </p>
        </div>
      ) : (
        <ul className="space-y-2 max-md:space-y-2.5">
          {notifications.map((n) => {
            const Icon = TYPE_ICON[n.type] ?? Bell;
            const isUnread = !n.read_at;
            const copy = notificationText(n, {
              actor: n.actor_user_id ? actorNames[n.actor_user_id] : undefined,
              contact: n.contact_id ? contactNames[n.contact_id] : undefined,
            }, t);
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => handleClick(n)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors max-md:min-h-[4.5rem] max-md:items-center max-md:rounded-2xl max-md:p-3.5 active:bg-muted/60",
                    isUnread
                      ? "border-primary/30 bg-primary/5 hover:border-primary/50"
                      : "border-border bg-card hover:border-border/70",
                  )}
                >
                  <div
                    className={cn(
                      "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg max-md:h-11 max-md:w-11 max-md:rounded-full",
                      isUnread ? "bg-primary/15 max-md:ring-2 max-md:ring-brand-bronze/50" : "bg-muted",
                    )}
                    aria-hidden
                  >
                    <Icon
                      className={cn(
                        "h-5 w-5",
                        isUnread ? "text-primary" : "text-muted-foreground",
                      )}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "truncate text-sm font-semibold",
                          isUnread ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {copy.title}
                      </span>
                      {isUnread && (
                        <span
                          aria-label={t("unread")}
                          className="h-2 w-2 flex-shrink-0 rounded-full bg-brand-bronze"
                        />
                      )}
                    </div>
                    {copy.body && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {copy.body}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground/70">
                      {formatDistanceToNow(new Date(n.created_at), {
                        locale: dateLocale,
                        addSuffix: true,
                      })}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
