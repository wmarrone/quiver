import { archimedesBaselineLabel } from '@/lib/archimedes/baselineLabel'
import { ArchimedesTrendButton } from '@/components/vcp/ArchimedesTrendButton'
import {
  ARCHIMEDES_TREND_DEFINITIONS,
  type ArchimedesTrendMetricKey,
} from '@/lib/vcp/archimedesTrends'
import { fmt$, fmt$k, pct } from '@/lib/vcp/chartFormat'
import {
  MetricCardShell,
  ScenarioMetricRow,
  bestIds,
} from '@/components/vcp/archimedesScenarioMetricChrome'
import { relativeChange } from '@/lib/format'
import { dbGrowthKind, dbNowFromSim } from '@/lib/archimedes/dbGrowth'
import type {
  ArchimedesPlannerSimulateResponse,
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesSimulateResponse,
  VcpPlannerActualsResponse,
} from '@quiver/types'
import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

type ScenarioEntry = {
  id: string
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  sim: ArchimedesSimResult
  isBaseline: boolean
}

export type ArchimedesScenarioMetricCardsProps = {
  data: ArchimedesSimulateResponse | ArchimedesPlannerSimulateResponse
  scenarios: ArchimedesScenarioInput[]
  horizonMonths: number
  mode?: 'calculator' | 'planner'
  actuals?: VcpPlannerActualsResponse | null
  onTrendOpen?: (key: ArchimedesTrendMetricKey) => void
}

function trendTitleAction(
  key: ArchimedesTrendMetricKey,
  actuals: VcpPlannerActualsResponse | null | undefined,
  onTrendOpen: ((key: ArchimedesTrendMetricKey) => void) | undefined,
): ReactNode {
  if (actuals == null || onTrendOpen == null) return undefined
  const def = ARCHIMEDES_TREND_DEFINITIONS[key]
  if (!def.hasSeries(actuals)) return undefined
  return <ArchimedesTrendButton onClick={() => onTrendOpen(key)} ariaLabel={def.ariaLabel} />
}

export function ArchimedesScenarioMetricCards({
  data,
  scenarios,
  horizonMonths,
  mode = 'calculator',
  actuals = null,
  onTrendOpen,
}: ArchimedesScenarioMetricCardsProps) {
  const baselineName = archimedesBaselineLabel(mode)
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

  const bestCumIds = bestIds(entries, (e) => e.sim.cumRev)
  const bestAnnualIds = bestIds(entries, (e) => e.sim.finalAnnual)
  const bestDbIds = bestIds(entries, (e) => e.sim.finalDB)
  const anyCapped = entries.some((e) => e.sim.finalUtil >= 0.8 - 1e-9)
  const bestUtilIds = bestIds(entries, (e) => e.sim.finalUtil)

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCardShell
        variant="gold"
        title={`Cumulative revenue · ${horizonMonths} mo`}
        titleAction={trendTitleAction('revenue', actuals, onTrendOpen)}
      >
        {entries.map((e) => (
          <ScenarioMetricRow
            key={`cum-${e.id}`}
            name={e.name}
            swatchClass={e.swatchClass}
            swatchStyle={e.swatchStyle}
            value={fmt$k(e.sim.cumRev)}
            delta={e.isBaseline ? null : relativeChange(data.base.cumRev, e.sim.cumRev)}
            isBest={bestCumIds.has(e.id)}
          />
        ))}
      </MetricCardShell>

      <MetricCardShell variant="forest" title={`Run rate at mo ${horizonMonths}`}>
        {entries.map((e) => (
          <ScenarioMetricRow
            key={`rr-${e.id}`}
            name={e.name}
            swatchClass={e.swatchClass}
            swatchStyle={e.swatchStyle}
            value={fmt$(e.sim.finalAnnual)}
            delta={e.isBaseline ? null : relativeChange(data.base.finalAnnual, e.sim.finalAnnual)}
            isBest={bestAnnualIds.has(e.id)}
            hint={
              <span className="text-muted-foreground hidden text-[10px] sm:inline">
                {fmt$(e.sim.finalMonthly)}/mo
              </span>
            }
          />
        ))}
      </MetricCardShell>

      <MetricCardShell
        variant="nightfall"
        title={`Database at mo ${horizonMonths}`}
        subtitle="Active patients"
        titleAction={trendTitleAction('activeDatabase', actuals, onTrendOpen)}
      >
        {entries.map((e) => {
          const growth = dbGrowthKind(dbNowFromSim(e.sim), e.sim.finalDB)
          return (
            <ScenarioMetricRow
              key={`db-${e.id}`}
              name={e.name}
              swatchClass={e.swatchClass}
              swatchStyle={e.swatchStyle}
              value={Math.round(e.sim.finalDB).toLocaleString()}
              delta={e.isBaseline ? null : relativeChange(data.base.finalDB, e.sim.finalDB)}
              isBest={bestDbIds.has(e.id)}
              hint={
                growth === 'growing' ? (
                  <TrendingUp className="text-forest size-3" aria-label="Growing" />
                ) : growth === 'shrinking' ? (
                  <TrendingDown className="text-destructive size-3" aria-label="Shrinking" />
                ) : (
                  <Minus className="text-muted-foreground size-3" aria-label="Flat" />
                )
              }
            />
          )
        })}
      </MetricCardShell>

      <MetricCardShell
        variant={anyCapped ? 'danger' : 'gold'}
        title={`Utilization at mo ${horizonMonths}`}
        subtitle={anyCapped ? 'At or above 80% target' : 'vs 80% target'}
        titleAction={trendTitleAction('availableHours', actuals, onTrendOpen)}
      >
        {entries.map((e) => (
          <ScenarioMetricRow
            key={`util-${e.id}`}
            name={e.name}
            swatchClass={e.swatchClass}
            swatchStyle={e.swatchStyle}
            value={pct(e.sim.finalUtil)}
            delta={e.isBaseline ? null : relativeChange(data.base.finalUtil, e.sim.finalUtil)}
            isBest={bestUtilIds.has(e.id)}
            hint={
              e.sim.wastedNow > 0.5 ? (
                <span className="text-destructive text-[10px]">
                  {Math.round(e.sim.wastedNow)} waste now
                </span>
              ) : null
            }
          />
        ))}
      </MetricCardShell>
    </div>
  )
}
