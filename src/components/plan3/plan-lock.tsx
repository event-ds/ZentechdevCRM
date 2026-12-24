import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'

import { Button, buttonVariants } from '@/components/ui/button'
import {
  FEATURE_LABELS,
  PLAN_TIER_LABELS,
  canAccess,
  normalizePlanTier,
  requiredPlan,
  type PlanFeature,
  type PlanTier,
} from '@/lib/plan-gate'
import { cn } from '@/lib/utils'

/**
 * Upgrade prompt shown in place of a feature the account's plan
 * does not include. Deliberately carries NO pricing — upgrades are
 * arranged with ZenTechDev directly, and tiers are only named.
 *
 * Usage:
 *   <PlanLock feature="quotation" currentTier={account.plan_tier}>
 *     <QuotationsPage />
 *   </PlanLock>
 * Children render untouched when the tier unlocks the feature;
 * without children it always renders the lock card (for nav items
 * / empty states that decide gating themselves).
 */
export function PlanLock({
  feature,
  currentTier,
  title,
  description,
  upgradeHref,
  onUpgrade,
  className,
  children,
}: {
  feature: PlanFeature
  currentTier?: PlanTier | number | null
  title?: string
  description?: string
  /** Link for the upgrade CTA (e.g. a WhatsApp/contact link). */
  upgradeHref?: string
  /** Click handler for the upgrade CTA; ignored if upgradeHref set. */
  onUpgrade?: () => void
  className?: string
  children?: ReactNode
}) {
  const tier = normalizePlanTier(currentTier)
  const required = requiredPlan(feature)

  if (children !== undefined && canAccess(tier, feature)) {
    return <>{children}</>
  }

  const featureLabel = FEATURE_LABELS[feature]

  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-10 text-center',
        className,
      )}
      role="note"
      aria-label={`${featureLabel} is available on ${PLAN_TIER_LABELS[required]}`}
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Lock className="size-5" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">
          {title ?? `${featureLabel} is part of ${PLAN_TIER_LABELS[required]}`}
        </p>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">
          {description ??
            `Your account is on ${PLAN_TIER_LABELS[tier]}. Upgrade to ${PLAN_TIER_LABELS[required]} to unlock ${featureLabel.toLowerCase()} and the rest of the studio suite.`}
        </p>
      </div>
      {upgradeHref ? (
        <a
          href={upgradeHref}
          className={cn(buttonVariants({ variant: 'default' }), 'mt-1')}
        >
          Talk to ZenTechDev to upgrade
        </a>
      ) : onUpgrade ? (
        <Button type="button" onClick={onUpgrade} className="mt-1">
          Talk to ZenTechDev to upgrade
        </Button>
      ) : null}
    </div>
  )
}
