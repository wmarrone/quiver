import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ArchimedesInputs, ArchimedesSimResult } from '@quiver/types'
import type { ReactNode } from 'react'
import { fmt$, pct } from '@/lib/vcp/chartFormat'

function KpiCell({
  label,
  value,
  hint,
  alert = false,
}: {
  label: string
  value: string
  hint?: string
  alert?: boolean
}) {
  return (
    <Card size="sm" className={cn(alert && 'border-destructive bg-destructive/5 shadow-none')}>
      <CardContent className="px-3.5 py-0">
        <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
          {label}
        </div>
        <div className={cn('mt-1 text-xl font-semibold tabular-nums', alert && 'text-destructive')}>
          {value}
        </div>
        {hint != null ? <div className="text-muted-foreground mt-0.5 text-xs">{hint}</div> : null}
      </CardContent>
    </Card>
  )
}

export type ArchimedesKpiGridProps = {
  sim: ArchimedesSimResult
  inputs: ArchimedesInputs
  horizon: number
  activeName: string
  /** Optional trend button rendered in the Revenue right now hero header. */
  revenueTrendButton?: ReactNode
}

export function ArchimedesKpiGrid({
  sim,
  inputs,
  horizon,
  activeName,
  revenueTrendButton,
}: ArchimedesKpiGridProps) {
  const utilAlert = sim.utilNow >= 0.98
  const wasteAlert = sim.wastedNow > 0.5

  return (
    <div className="flex flex-col gap-3.5">
      <Card className="bg-muted/40 border-border">
        <CardContent className="px-4 py-0">
          <div className="flex items-start justify-between gap-2">
            <div className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wide">
              Revenue right now · {activeName}
            </div>
            {revenueTrendButton != null ? (
              <div className="shrink-0">{revenueTrendButton}</div>
            ) : null}
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
            {fmt$(sim.annualNow)}
            <span className="text-muted-foreground text-lg font-semibold"> / yr</span>
          </div>
          <div className="text-muted-foreground mt-1 text-sm">
            {fmt$(sim.monthlyNow)} per month · database of{' '}
            {Math.round(inputs.activeDatabase).toLocaleString()}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <KpiCell
          label="Capacity used now"
          value={pct(sim.utilNow)}
          alert={utilAlert}
          hint={utilAlert ? 'Provider is fully booked' : 'Room to see more patients'}
        />
        <KpiCell
          label="New opps wasted / mo"
          value={String(Math.round(sim.wastedNow))}
          alert={wasteAlert}
          hint={
            wasteAlert
              ? inputs.tpaEnabled
                ? `${Math.round(sim.wastedPrivNow)} private · ${Math.round(sim.wastedTpaNow)} TPA`
                : 'All private-pay demand you can’t serve'
              : 'All demand is served'
          }
        />
        <KpiCell
          label={`Annual revenue · month ${horizon}`}
          value={fmt$(sim.finalAnnual)}
          hint={`Projected over ${horizon} months`}
        />
        <KpiCell
          label={`Active database · month ${horizon}`}
          value={Math.round(sim.finalDB).toLocaleString()}
          hint={sim.finalDB >= inputs.activeDatabase ? 'Growing' : 'Shrinking under decline'}
        />
        <KpiCell
          label="Revenue / provider hour"
          value={fmt$(sim.revPerHourNow)}
          hint="Value per hour of capacity"
        />
        <KpiCell
          label="TPA share of revenue"
          value={pct(sim.tpaRevShareNow)}
          hint={`vs ${pct(1 - sim.tpaRevShareNow)} private pay`}
        />
      </div>
    </div>
  )
}
