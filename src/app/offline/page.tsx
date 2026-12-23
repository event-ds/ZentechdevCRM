import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { WifiOff } from 'lucide-react';

import { brand } from '@/lib/brand.config';

/**
 * Public offline fallback. The service worker precaches this page and
 * serves it when a navigation fails with no network (see
 * public/sw.js). It must stay unauthenticated and dependency-light:
 * plain anchor for retry (full navigation, no client JS needed), so
 * it renders even if the JS bundle itself never made it into cache.
 */

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Pwa');
  return { title: t('offlineTitle') };
}

export default async function OfflinePage() {
  const t = await getTranslations('Pwa');

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-[#0B0F0D] px-6 text-center">
      {/* Plain <img>: static brand asset, precached by the SW. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/logo-mark.png"
        alt=""
        width={88}
        height={88}
        className="h-22 w-22"
      />
      <p className="font-heading mt-1 text-lg font-semibold tracking-tight text-[#FFFAF0]">
        {brand.name}
      </p>
      <span aria-hidden className="mt-4 h-px w-12 bg-[#B08D57]" />
      <WifiOff className="mt-8 h-6 w-6 text-[#B08D57]" aria-hidden />
      <h1 className="font-heading mt-3 text-2xl font-semibold text-[#FFFAF0]">
        {t('offlineTitle')}
      </h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#FFFAF0]/65">
        {t('offlineDescription')}
      </p>
      <a
        href="/dashboard"
        className="mt-7 inline-flex h-10 items-center justify-center rounded-lg bg-[#3E5A3F] px-5 text-sm font-medium text-[#FFFAF0] transition-colors hover:bg-[#3E5A3F]/85"
      >
        {t('offlineRetry')}
      </a>
    </main>
  );
}
