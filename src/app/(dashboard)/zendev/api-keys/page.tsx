'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { ApiKeysSettings } from '@/components/settings/api-keys-settings';

/**
 * API keys — ZenDev-only. Removed from client Settings; middleware
 * gates this page (and /api/account/api-keys for every method)
 * behind the ZenDev session cookie. See src/lib/zendev/gate.ts.
 */
export default function ZenDevApiKeysPage() {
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
        API keys
      </h1>
      <p className="text-muted-foreground mt-1 mb-6 text-sm">
        Team-only. Clients do not see this in Settings.
      </p>
      <ApiKeysSettings />
    </div>
  );
}
