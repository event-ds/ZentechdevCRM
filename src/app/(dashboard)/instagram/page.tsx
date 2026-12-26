import { getTranslations } from 'next-intl/server';

import { getCurrentAccount } from '@/lib/auth/account';
import { hasMinRole } from '@/lib/auth/roles';
import {
  instagramSetupStatus,
  loadInstagramPageData,
  loadMessages,
} from '@/lib/instagram/server';
import { isWindowOpen } from '@/lib/instagram/graph';
import { demoConversations, demoRules } from '@/lib/instagram/types';
import {
  InstagramInbox,
  InstagramLog,
  InstagramRules,
  InstagramTabs,
  InstagramZenDevTools,
} from './instagram-client';

export const dynamic = 'force-dynamic';

const SAND = '#D9C7A3';
const FOREST = '#1F2A1F';

type Tab = 'inbox' | 'rules' | 'log';

export default async function InstagramPage({
  searchParams,
}: {
  searchParams: Promise<{ ig?: string; tab?: string; c?: string }>;
}) {
  // Independent of each other — one round-trip instead of five awaits.
  const [t, { ig, tab: tabParam, c }, ctx] = await Promise.all([
    getTranslations('Instagram'),
    searchParams,
    getCurrentAccount(),
  ]);
  const tab: Tab =
    tabParam === 'rules' || tabParam === 'log' ? tabParam : 'inbox';
  // An explicitly selected thread (?c=) is known before the list
  // loads, so fetch its messages in the same round-trip. Scoped by
  // accountId from the session, so an unknown/foreign id returns [].
  // loadMessages never throws on query errors; the catch only guards
  // the not-awaited paths below against unhandled rejections.
  const selectedMessages = c
    ? loadMessages(ctx.accountId, c).catch(() => [])
    : null;
  // All three tabs' data in ONE parallel round-trip: tab switching
  // is then instant client state (keep-alive panels), never a
  // navigation + refetch per switch.
  const { connection, issue, conversations, rules, events } =
    await loadInstagramPageData(ctx.accountId, {
      selectedConversationId: c ?? null,
    });
  const connected = Boolean(connection);
  const setup = instagramSetupStatus();
  const migrationDone = issue !== 'table';
  const envMissing = !setup.appId || !setup.appSecret;
  // Connecting with missing env or a missing ig_accounts table can
  // only fail in the OAuth callback — disable with the reason shown
  // instead of a dead click. A missing verify token does not block
  // connecting (it only gates webhook verification).
  const connectDisabledReason = connected
    ? null
    : envMissing
      ? t('setupEnv')
      : !migrationDone
        ? t('setupTable')
        : null;
  // Demo preview only where live data cannot exist yet: no connection
  // for the inbox; missing table for rules. Real rules stay editable
  // before connecting (they just don't fire until webhooks are live).
  const inboxDemo = !connected;
  const shownConversations = inboxDemo ? demoConversations : conversations;
  const rulesReadOnly = issue === 'table';
  const shownRules = rulesReadOnly ? demoRules : rules;

  const matched = shownConversations.find((conv) => conv.id === c) ?? null;
  const selected = matched ?? shownConversations[0] ?? null;
  // Mobile DM pattern: list first, thread only after an explicit tap
  // (?c=). Desktop keeps auto-selecting the first conversation.
  const explicitSelection = matched !== null;
  const mobileThread = tab === 'inbox' && explicitSelection;
  // Inbox panel stays mounted across tab switches, so its thread
  // messages load up front whichever tab was deep-linked.
  const messages =
    !connected || !selected
      ? []
      : selectedMessages && selected.id === c
        ? await selectedMessages
        : await loadMessages(ctx.accountId, selected.id);

  const statusMessage =
    ig === 'connected'
      ? t('statusConnected')
      : ig === 'connected-subscribe-failed'
        ? t('statusSubscribeFailed')
        : ig === 'cancelled'
          ? t('statusCancelled')
          : ig === 'error-already-connected'
            ? t('statusAlreadyConnected')
            : ig?.startsWith('error') || ig?.startsWith('setup')
              ? t('statusError')
              : null;

  return (
    <div
      className="mx-auto w-full max-w-6xl min-w-0 overflow-x-clip max-md:mx-[-1rem] max-md:-mt-4 max-md:-mb-6 max-md:max-w-none max-md:p-0 sm:max-md:mx-[-1.5rem] sm:max-md:-mt-6"
      style={{ background: '#FFFAF0', color: '#0B0F0D' }}
    >
      <div
        className={`flex items-center justify-between gap-3 max-md:px-4 max-md:pt-3 ${mobileThread ? 'max-md:hidden' : ''}`}
      >
        <h1
          className="min-w-0 truncate text-2xl font-bold max-md:text-xl"
          style={{ color: FOREST }}
        >
          {t('title')}
        </h1>
        {/* ZenDev tools: lock icon only, top-right beside the headline.
            Password pop-up holds Connect/Reconnect/Disconnect + status. */}
        <InstagramZenDevTools
          connected={connected}
          username={connection?.username ?? null}
          lastSyncedAt={connection?.lastSyncedAt ?? null}
          tokenExpiresAt={connection?.tokenExpiresAt ?? null}
          lastError={connection?.lastError ?? null}
          canManage={hasMinRole(ctx.role, 'admin')}
          disabledReason={connectDisabledReason}
        />
      </div>
      {statusMessage && (
        <p
          className={`mt-3 rounded-2xl border bg-white px-4 py-3 text-sm max-md:mx-4 ${mobileThread ? 'max-md:hidden' : ''}`}
          style={{ borderColor: SAND }}
        >
          {statusMessage}
        </p>
      )}

      <InstagramTabs
        initialTab={tab}
        navLabel={t('title')}
        hideNavOnMobile={mobileThread}
        labels={{
          inbox: t('tabInbox'),
          rules: t('tabRules'),
          log: t('tabLog'),
        }}
        panels={{
          inbox: (
            <div
              className={`mt-4 ${mobileThread ? 'max-md:mt-0' : 'max-md:mt-3'}`}
            >
              {!connected && !mobileThread && (
                <div
                  className="mb-3 rounded-2xl border bg-white px-4 py-3 max-md:mx-4"
                  style={{ borderColor: SAND }}
                >
                  <p
                    className="text-sm font-semibold"
                    style={{ color: FOREST }}
                  >
                    {t('setupPending')}
                  </p>
                  <p className="mt-1 text-xs opacity-70">{t('demoNote')}</p>
                </div>
              )}
              <InstagramInbox
                conversations={shownConversations}
                selected={selected}
                explicitSelection={explicitSelection}
                messages={messages}
                demo={inboxDemo}
                canReply={hasMinRole(ctx.role, 'agent')}
                windowOpen={isWindowOpen(selected?.windowExpiresAt ?? null)}
              />
            </div>
          ),
          rules: (
            <div className="mt-4 max-md:px-4 max-md:pb-4">
              <InstagramRules
                rules={shownRules}
                canManage={hasMinRole(ctx.role, 'admin')}
                readOnly={rulesReadOnly}
              />
            </div>
          ),
          log: (
            <div className="mt-4 max-md:px-4 max-md:pb-4">
              <InstagramLog events={events} />
            </div>
          ),
        }}
      />
    </div>
  );
}
