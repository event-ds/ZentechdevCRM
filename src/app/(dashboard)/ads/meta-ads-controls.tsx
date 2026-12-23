"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import type { AdAccountOption } from "@/lib/meta-ads/types";

interface Props {
  connected: boolean;
  setupIssue: "env" | "table" | null;
  accounts: AdAccountOption[];
  selectedId: string | null;
  canManage: boolean;
}

export function MetaAdsControls({
  connected,
  setupIssue,
  accounts,
  selectedId,
  canManage,
}: Props) {
  const t = useTranslations("AdsPage");
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (!canManage) return null;

  const select = async (adAccountId: string) => {
    setBusy(true);
    try {
      await fetch("/api/meta-ads/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adAccountId }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm(t("disconnectConfirm"))) return;
    setBusy(true);
    try {
      await fetch("/api/meta-ads/disconnect", { method: "POST" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const buttonClass =
    "inline-flex min-h-11 touch-manipulation items-center justify-center rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 max-sm:flex-1";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {connected && accounts.length > 1 && (
        <select
          aria-label={t("adAccountLabel")}
          className="min-h-11 max-w-full touch-manipulation rounded-full border bg-white px-3 py-2 text-base sm:text-sm max-sm:w-full"
          style={{ borderColor: "#D9C7A3" }}
          value={selectedId ?? ""}
          disabled={busy}
          onChange={(e) => void select(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
      )}
      <a
        href="/api/meta-ads/connect"
        className={buttonClass}
        style={{ background: "#3E5A3F" }}
        aria-disabled={setupIssue !== null}
      >
        {connected ? t("reconnect") : t("connect")}
      </a>
      {connected && (
        <button
          type="button"
          onClick={() => void disconnect()}
          disabled={busy}
          className={buttonClass}
          style={{ background: "#B08D57" }}
        >
          {t("disconnect")}
        </button>
      )}
    </div>
  );
}
