import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@quiver/core-ui/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import { definitionById, LEVER_ENTRY_IDS, leverPlainLanguage } from '@quiver/definitions'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  ARCHIMEDES_USED_HOURS_DEFINITION,
} from '@quiver/types'
import {
  ADJUSTMENT_BUCKET_KEYS,
  emptyAdjustmentBuckets,
  type AdjustmentBuckets,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { formatUsdFromCents } from '@/lib/format'
import { CircleHelp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LEVER_COACHING } from '@/lib/vcp/leverCoaching'

export const ARCHIMEDES_HELP_TITLE = 'Inputs and how the engine works'

export function ArchimedesHelpToggle({
  pressed,
  onClick,
  className,
}: {
  pressed: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          className={cn('text-muted-foreground shrink-0', className)}
          onClick={onClick}
          aria-label={ARCHIMEDES_HELP_TITLE}
          aria-pressed={pressed}
        >
          <CircleHelp className="size-4" aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{ARCHIMEDES_HELP_TITLE}</TooltipContent>
    </Tooltip>
  )
}

function preventDismiss(event: { preventDefault: () => void }) {
  event.preventDefault()
}

function bucketSentence(label: string, buckets: AdjustmentBuckets): string {
  const money = (cents: number) => formatUsdFromCents(cents)
  return `${label} ${money(buckets.price_concession)} concession, ${money(buckets.write_off)} write-off, ${money(buckets.negotiated_rate)} negotiated rate, ${money(buckets.other)} other.`
}

function revenueWindowBuckets(actuals: VcpPlannerActualsResponse): AdjustmentBuckets | null {
  const series = actuals.revenueMonthlySeries
  if (series == null) return null
  const totals = emptyAdjustmentBuckets()
  let saw = false
  for (const point of series) {
    const buckets = point.adjustmentBuckets
    if (buckets == null) continue
    saw = true
    for (const key of ADJUSTMENT_BUCKET_KEYS) totals[key] += buckets[key]
  }
  return saw ? totals : null
}

export function ArchimedesHelpPane({
  open,
  onOpenChange,
  actuals = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  actuals?: VcpPlannerActualsResponse | null
}) {
  const revenueBuckets = actuals == null ? null : revenueWindowBuckets(actuals)
  return (
    <Sheet modal={false} open={open} onOpenChange={onOpenChange}>
      <SheetContent
        overlay={false}
        side="right"
        data-archimedes-help-pane=""
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 data-[side=right]:sm:max-w-xl"
        onInteractOutside={preventDismiss}
        onPointerDownOutside={preventDismiss}
      >
        <SheetHeader className="border-border shrink-0 space-y-1 border-b px-6 pb-4 pr-14 pt-6">
          <SheetTitle>{ARCHIMEDES_HELP_TITLE}</SheetTitle>
          <SheetDescription>
            How VCP projections turn clinic inputs into monthly results, and what each input means.
          </SheetDescription>
        </SheetHeader>
        <div className="text-muted-foreground min-h-0 flex-1 overflow-y-auto px-6 py-4 text-sm">
          {revenueBuckets != null || actuals?.breakdowns != null ? (
            <p>
              Window adjustment buckets.
              {revenueBuckets != null ? ` ${bucketSentence('Revenue', revenueBuckets)}` : ''}
              {actuals?.breakdowns != null
                ? ` ${bucketSentence('ATP', actuals.breakdowns.atp)} ${bucketSentence('Private ATP', actuals.breakdowns.privateAtp)} ${bucketSentence('Fitting fee', actuals.breakdowns.tpaFit)} ${bucketSentence('Add-on', actuals.breakdowns.tpaAddl)}`
                : ''}
            </p>
          ) : null}
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-2.5">
              <h3 className="text-foreground text-sm font-semibold tracking-tight">
                How the engine works
              </h3>
              <p>
                <span className="text-foreground font-medium">Monthly engine.</span> Inputs are
                normalized to months. Annual figures convert (existing-patient time ÷12, annual
                decline → monthly equivalent); repurchase is already monthly.
              </p>
              <p>
                <span className="text-foreground font-medium">Capacity is the constraint.</span>{' '}
                Each month, provider minutes are allocated in order: existing-patient maintenance,
                repurchase fittings, then new-patient acquisition. Surplus demand shows up as wasted
                opportunities when the schedule is full.
              </p>
              <p>
                <span className="text-foreground font-medium">Revenue &amp; payer mix.</span>{' '}
                Private-pay and TPA opportunities are separate counts. Private buyers earn ATP; TPA
                fittings earn the fitting fee plus add-ons. Both draw on the same capacity.
              </p>
              <p>
                <span className="text-foreground font-medium">Booked and billed channel.</span> The
                Planner splits private and TPA two ways. New-patient demand, new buyers, and the TPA
                fit rate use the booked channel: the payer channel on the appointment type. Revenue,
                ATP, and units use the billed channel: a sale is TPA when the invoice or a payment
                carries a managed-care plan. The two can disagree for the same patient.
              </p>
              <p>
                <span className="text-foreground font-medium">Database dynamics.</span> Each month
                the active database loses patients to decline and gains new buyers, so a growing
                database tightens capacity for new acquisition over time.
              </p>
            </section>

            {ARCHIMEDES_LEVER_GROUPS.map((group) => {
              const items = ARCHIMEDES_LEVER_DEFINITIONS.filter((d) => d.group === group)
              return (
                <section key={group} className="flex flex-col gap-3">
                  <h3 className="text-foreground text-sm font-semibold tracking-tight">{group}</h3>
                  {items.map((item) => (
                    <div key={item.key} className="flex flex-col gap-0.5">
                      <div className="text-foreground text-sm font-medium">
                        {item.label}{' '}
                        <span className="text-muted-foreground font-normal">({item.unit})</span>
                      </div>
                      <p className="text-xs leading-relaxed">{leverPlainLanguage(item.key)}</p>
                      {LEVER_COACHING[item.key] != null ? (
                        <p className="text-xs leading-relaxed">{LEVER_COACHING[item.key]}</p>
                      ) : null}
                      <Link
                        className="text-xs underline"
                        to={`/definitions#${LEVER_ENTRY_IDS[item.key]}`}
                      >
                        Full definition
                      </Link>
                    </div>
                  ))}
                  {group === 'Capacity' ? (
                    <div className="flex flex-col gap-0.5">
                      <div className="text-foreground text-sm font-medium">
                        {ARCHIMEDES_USED_HOURS_DEFINITION.label}{' '}
                        <span className="text-muted-foreground font-normal">
                          ({ARCHIMEDES_USED_HOURS_DEFINITION.unit})
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed">
                        {definitionById('vcp.used-provider-hours').plainLanguage}
                      </p>
                    </div>
                  ) : null}
                </section>
              )
            })}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
