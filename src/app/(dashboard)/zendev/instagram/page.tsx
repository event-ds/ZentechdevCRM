import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';

import { getCurrentAccount } from '@/lib/auth/account';
import { hasMinRole } from '@/lib/auth/roles';
import {
  instagramSetupStatus,
  loadInstagramPageData,
} from '@/lib/instagram/server';
import { InstagramControls } from '../../instagram/instagram-client';

export const dynamic = 'force-dynamic';

/**
 * Instagram connect / reconnect / disconnect — ZenDev-only.
 * ZenTechDev sets Instagram up for clients, so these controls live
 * behind the ZenDev lock (middleware gates this page and the
 * connect/disconnect APIs), never in the client Instagram tab.
 * The client tab only shows clean status at the bottom.
 */
export default async function ZenDevInstagramPage({
  searchParams,
}: {
  searchParams: Promise<{ ig?: string }>;
}) {
  const [t, tIg, { ig }, ctx] = await Promise.all([
    getTranslations('ZenDev'),
    getTranslations('Instagram'),
    searchParams,
    getCurrentAccount(),
  ]);
  const { connection, issue } = await loadInstagramPageData(ctx.accountId);
  const connected = Boolean(connection);
  const setup = instagramSetupStatus();
  const envMissing = !setup.appId || !setup.appSecret;
  const migrationDone = issue !== 'table';
  const disabledReason = connected
    ? null
    : envMissing
      ? tIg('setupEnv')
      : !migrationDone
        ? tIg('setupTable')
        : null;

  const statusMessage =
    ig === 'connected'
      ? tIg('statusConnected')
      : ig === 'connected-subscribe-failed'
        ? tIg('statusSubscribeFailed')
        : ig === 'cancelled'
          ? tIg('statusCancelled')
          : ig === 'error-already-connected'
            ? tIg('statusAlreadyConnected')
            : ig?.startsWith('error') || ig?.startsWith('setup')
              ? tIg('statusError')
              : null;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Link
        href="/zendev"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center gap-1.5 text-sm font-medium"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        ZenDev
      </Link>
      <h1 className="font-heading text-foreground mt-1 text-2xl font-semibold tracking-tight">
        {t('instagram')}
      </h1>
      <p className="text-muted-foreground mt-1 mb-6 text-sm">
        {t('instagramDesc')}
      </p>

      {statusMessage && (
        <p className="border-border bg-card mb-4 rounded-2xl border px-4 py-3 text-sm">
          {statusMessage}
        </p>
      )}

      <section className="border-border bg-card rounded-2xl border p-4 sm:p-5">
        <p className="text-sm font-semibold">
          {connected
            ? tIg('connectedAs', {
                username: connection?.username ?? connection?.igUserId ?? '',
              })
            : tIg('notConnected')}
        </p>
        {connection?.lastSyncedAt && (
          <p className="text-muted-foreground mt-1 text-sm">
            {tIg('lastSynced', {
              time: new Date(connection.lastSyncedAt).toLocaleString(),
            })}
          </p>
        )}
        {connection?.lastError && (
          <p className="mt-1 text-sm text-red-700">
            {tIg('lastError', { code: connection.lastError })}
          </p>
        )}
        <div className="mt-4">
          <InstagramControls
            connected={connected}
            canManage={hasMinRole(ctx.role, 'admin')}
            disabledReason={disabledReason}
          />
        </div>
      </section>
    </div>
  );
}
