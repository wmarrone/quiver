import { archimedesBaselineLabel } from '@/lib/archimedes/baselineLabel'
import { ArchimedesTrendButton } from '@/components/vcp/ArchimedesTrendButton'
import {
  ARCHIMEDES_TREND_DEFINITIONS,
  type ArchimedesTrendMetricKey,
} from '@/lib/vcp/archimedesTrends'
import { pct } from '@/lib/vcp/chartFormat'
import { ScenarioMetricRow, bestIds } from '@/components/vcp/archimedesScenarioMetricChrome'
import { relativeChange } from '@/lib/format'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesPlannerSimulateResponse,
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesSimulateResponse,
  VcpPlannerActualsResponse,
} from '@quiver/types'
import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

function DriverComparePanel({
  title,
  subtitle,
  titleAction,
  alert = false,
  children,
}: {
  title: string
  subtitle?: string
  titleAction?: ReactNode
  alert?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'bg-card border-border shadow-card flex min-w-0 flex-col gap-2.5 rounded-xl border px-4 py-3.5',
        alert && 'border-destructive bg-destructive/5',
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <div className="inline-flex min-w-0 items-center gap-1">
          <div className="text-foreground text-sm font-semibold tracking-tight">{title}</div>
          {titleAction}
        </div>
        {subtitle != null ? (
          <div className="text-muted-foreground text-xs leading-snug">{subtitle}</div>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  )
}

type ScenarioEntry = {
  id: string
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  sim: ArchimedesSimResult
  isBaseline: boolean
}

function fmtInt(v: number): string {
  return Math.round(v).toLocaleString()
}

function demandTotal(sim: ArchimedesSimResult): number {
  return sim.availNewResolved + sim.tpaNewResolved
}

function haidStartAnnual(sim: ArchimedesSimResult): number {
  return (sim.haidPrivNow + sim.haidTpaNow) * 12
}

function haidEndAnnual(sim: ArchimedesSimResult): number {
  return (sim.haidPrivFinal + sim.haidTpaFinal) * 12
}

export type ArchimedesDriverPanelsProps = {
  data: ArchimedesSimulateResponse | ArchimedesPlannerSimulateResponse
  scenarios: ArchimedesScenarioInput[]
  horizonMonths: number
  mode?: 'calculator' | 'planner'
  actuals?: VcpPlannerActualsResponse | null
  onTrendOpen?: (key: ArchimedesTrendMetricKey) => void
}

export function ArchimedesDriverPanels({
  data,
  scenarios,
  horizonMonths,
  mode = 'calculator',
  actuals = null,
  onTrendOpen,
}: ArchimedesDriverPanelsProps) {
  const baselineName = archimedesBaselineLabel(mode)
  const newPatientTrendDef = ARCHIMEDES_TREND_DEFINITIONS.availNew
  const showNewPatientTrend =
    actuals != null && onTrendOpen != null && newPatientTrendDef.hasSeries(actuals)
  const entries: ScenarioEntry[] = [
    {
      id: 'base',
      name: baselineName,
      swatchClass: 'bg-foreground',
      sim: data.base,
      isBaseline: true,
    },
  ]
  if (mode === 'planner' && data.maxUtilization != null) {
    entries.push({
      id: 'max',
      name: 'Max Utilization',
      swatchClass: 'bg-forest-600',
      sim: data.maxUtilization,
      isBaseline: false,
    })
  }
  for (const scn of data.scenarios) {
    const local = scenarios.find((s) => s.id === scn.id)
    entries.push({
      id: scn.id,
      name: local?.name ?? scn.id,
      swatchStyle: local != null ? { backgroundColor: local.color } : undefined,
      sim: scn.sim,
      isBaseline: false,
    })
  }

  const baselineDemand = demandTotal(data.base)
  const baselineHaidEnd = haidEndAnnual(data.base)
  const baselinePrivShare = 1 - data.base.tpaRevShareNow
  const anyWaste = entries.some((e) => e.sim.wastedNow > 0.5)
  const bestDemandIds = bestIds(entries, (e) => demandTotal(e.sim))
  const bestHaidIds = bestIds(entries, (e) => haidEndAnnual(e.sim))
  const bestPrivMixIds = bestIds(entries, (e) => 1 - e.sim.tpaRevShareNow)

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <DriverComparePanel
        title="New demand / mo"
        subtitle="now · booked channel"
        alert={anyWaste}
        titleAction={
          showNewPatientTrend ? (
            <ArchimedesTrendButton
              onClick={() => onTrendOpen('availNew')}
              ariaLabel={newPatientTrendDef.ariaLabel}
            />
          ) : undefined
        }
      >
        {entries.map((e) => {
          const total = demandTotal(e.sim)
          const waste = e.sim.wastedNow > 0.5
          return (
            <ScenarioMetricRow
              key={`demand-${e.id}`}
              name={e.name}
              swatchClass={e.swatchClass}
              swatchStyle={e.swatchStyle}
              value={fmtInt(total)}
              delta={e.isBaseline ? null : relativeChange(baselineDemand, total)}
              isBest={bestDemandIds.has(e.id)}
              hint={
                <span
                  className={
                    waste
                      ? 'text-destructive text-[10px] tabular-nums'
                      : 'text-muted-foreground text-[10px] tabular-nums'
                  }
                >
                  {fmtInt(e.sim.availNewResolved)} priv · {fmtInt(e.sim.tpaNewResolved)} TPA
                  {waste ? ` · ${fmtInt(e.sim.wastedNow)} waste` : ''}
                </span>
              }
            />
          )
        })}
      </DriverComparePanel>

      <DriverComparePanel title="HAID units / yr" subtitle={`Start → mo ${horizonMonths}`}>
        {entries.map((e) => {
          const start = haidStartAnnual(e.sim)
          const end = haidEndAnnual(e.sim)
          const trajectory = end - start
          const trajKind =
            Math.abs(trajectory) <= 0.5 ? 'flat' : trajectory > 0 ? 'growing' : 'shrinking'
          return (
            <ScenarioMetricRow
              key={`haid-${e.id}`}
              name={e.name}
              swatchClass={e.swatchClass}
              swatchStyle={e.swatchStyle}
              value={fmtInt(end)}
              delta={e.isBaseline ? null : relativeChange(baselineHaidEnd, end)}
              isBest={bestHaidIds.has(e.id)}
              hint={
                <span className="inline-flex items-center gap-1 text-[10px] tabular-nums">
                  <span className="text-muted-foreground">
                    {fmtInt(start)}→{fmtInt(end)}
                  </span>
                  {trajKind === 'growing' ? (
                    <TrendingUp className="text-forest size-3" aria-label="Growing" />
                  ) : trajKind === 'shrinking' ? (
                    <TrendingDown className="text-destructive size-3" aria-label="Shrinking" />
                  ) : (
                    <Minus className="text-muted-foreground size-3" aria-label="Flat" />
                  )}
                </span>
              }
            />
          )
        })}
      </DriverComparePanel>

      <DriverComparePanel title="Revenue mix" subtitle="now · private share">
        {entries.map((e) => {
          const privShare = 1 - e.sim.tpaRevShareNow
          return (
            <ScenarioMetricRow
              key={`rev-${e.id}`}
              name={e.name}
              swatchClass={e.swatchClass}
              swatchStyle={e.swatchStyle}
              value={pct(privShare)}
              delta={e.isBaseline ? null : relativeChange(baselinePrivShare, privShare)}
              isBest={bestPrivMixIds.has(e.id)}
              hint={
                <span className="text-muted-foreground text-[10px] tabular-nums">
                  {pct(e.sim.tpaRevShareNow)} TPA
                </span>
              }
            />
          )
        })}
      </DriverComparePanel>
    </div>
  )
}
