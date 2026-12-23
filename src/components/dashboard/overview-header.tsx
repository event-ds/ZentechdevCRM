'use client'

import { useRouter } from 'next/navigation'
import { Briefcase, ChevronDown, Plus, Radio, UserPlus, Zap } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  OVERVIEW_RANGES,
  minutesBetween,
  needsSetup,
  type DashboardOverview,
  type OverviewRange,
} from '@/lib/dashboard/overview'
import { Skeleton } from './skeleton'
import { useFormatDuration } from './use-format-duration'
import { WhatsAppHealthChip } from './whatsapp-health-chip'

const NEW_ITEMS = [
  { key: 'newContact', href: '/contacts', icon: UserPlus },
  { key: 'newDeal', href: '/pipelines', icon: Briefcase },
  { key: 'newBroadcast', href: '/broadcasts/new', icon: Radio },
  { key: 'newAutomation', href: '/automations/new', icon: Zap },
] as const

function partOfDay(date: Date): 'morning' | 'afternoon' | 'evening' {
  const h = date.getHours()
  if (h < 12) return 'morning'
  if (h < 18) return 'afternoon'
  return 'evening'
}

export function OverviewHeader({
  data,
  now,
  name,
  range,
  onRangeChange,
}: {
  data: DashboardOverview | null
  now: number
  name: string | null
  range: OverviewRange
  onRangeChange: (range: OverviewRange) => void
}) {
  const t = useTranslations('Dashboard.overview.header')
  const router = useRouter()
  const formatDuration = useFormatDuration()
  const firstName = name?.trim().split(/\s+/)[0] || null

  let context: string | null = null
  if (data) {
    const a = data.attention
    if (needsSetup(data.setup)) context = t('contextSetup')
    else if (a.waiting > 0 && a.oldestWaitingSince)
      context = t('contextWaiting', {
        count: a.waiting,
        wait: formatDuration(minutesBetween(a.oldestWaitingSince, now)),
      })
    else context = t('contextClear')
  }

  return (
    <>
    <div className="flex flex-wrap items-end justify-between gap-4 max-md:flex-col max-md:items-stretch max-md:gap-3">
      <div className="min-w-0">
        {data ? (
          <>
            <h2 className="text-xl font-semibold tracking-tight text-foreground max-md:text-[26px] max-md:leading-tight">
              {firstName
                ? t(`greeting.${partOfDay(new Date(now))}`, { name: firstName })
                : t(`greetingNoName.${partOfDay(new Date(now))}`)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground max-md:text-[13px]">{context}</p>
          </>
        ) : (
          <>
            <Skeleton className="h-6 w-56 max-w-full" />
            <Skeleton className="mt-2 h-4 w-80 max-w-full" />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:justify-between">
        <WhatsAppHealthChip />
        <Tabs value={String(range)} onValueChange={(v) => onRangeChange(Number(v) as OverviewRange)}>
          <TabsList aria-label={t('rangeLabel')}>
            {OVERVIEW_RANGES.map((r) => (
              <TabsTrigger key={r} value={String(r)} className="px-2.5 text-xs">
                {t(`range.${r}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <DropdownMenu>
          <DropdownMenuTrigger className={`${buttonVariants({ size: 'sm' })} max-md:hidden`}>
            <Plus aria-hidden />
            {t('new')}
            <ChevronDown className="opacity-70" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {NEW_ITEMS.map(({ key, href, icon: Icon }) => (
              <DropdownMenuItem key={key} onClick={() => router.push(href)}>
                <Icon aria-hidden />
                {t(key)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    {/* Mobile quick actions — story-style circles with a bronze
        gradient ring, replacing the desktop "New" dropdown. */}
    <nav
      aria-label={t('new')}
      className="-mx-4 flex gap-4 overflow-x-auto px-4 pt-1 pb-1 sm:max-md:-mx-6 sm:max-md:px-6 [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden"
    >
      {NEW_ITEMS.map(({ key, href, icon: Icon }) => (
        <button
          key={key}
          type="button"
          onClick={() => router.push(href)}
          className="flex w-16 shrink-0 flex-col items-center gap-1.5 transition-transform active:scale-95"
        >
          <span className="rounded-full bg-gradient-to-tr from-brand-bronze via-brand-sand to-brand-pine p-[2.5px]">
            <span className="flex size-14 items-center justify-center rounded-full border-2 border-background bg-card text-foreground">
              <Icon className="size-6" aria-hidden />
            </span>
          </span>
          <span className="w-full truncate text-center text-[11px] font-medium text-foreground">
            {t(key)}
          </span>
        </button>
      ))}
    </nav>
    </>
  )
}
