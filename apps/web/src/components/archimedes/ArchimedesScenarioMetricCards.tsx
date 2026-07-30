import { fmt$, fmt$k, pct } from '@/components/archimedes/format'
import {
  formatRelativeChangePct,
  relativeChange,
  relativeChangeTone,
} from '@/components/vcp/vcpBreakoutMetrics'
import { dbGrowthKind, dbNowFromSim } from '@/components/vcp/vcpDbGrowth'
import { SignatureCard } from '@quiver/core-ui/components/ui/metric-card'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ArchimedesSimResult, ArchimedesSimulateResponse } from '@quiver/types'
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

function toneClass(tone: 'up' | 'down' | 'flat'): string {
  if (tone === 'up') return 'text-forest'
  if (tone === 'down') return 'text-destructive'
  return 'text-muted-foreground'
}

function ScenarioMetricRow({
  name,
  swatchClass,
  swatchStyle,
  value,
  delta,
  hint,
}: {
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  value: string
  delta: number | null
  hint?: ReactNode
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-xs leading-snug">
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span
          className={cn('size-2 shrink-0 rounded-full', swatchClass)}
          style={swatchStyle}
          aria-hidden
        />
        <span className="truncate font-medium">{name}</span>
      </span>
      <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
        <span className="font-semibold">{value}</span>
        {delta == null ? (
          <span className="text-muted-foreground w-10 text-right">—</span>
        ) : (
          <span
            className={cn('w-10 text-right font-semibold', toneClass(relativeChangeTone(delta)))}
          >
            {formatRelativeChangePct(delta)}
          </span>
        )}
        {hint}
      </span>
    </div>
  )
}

function MetricCardShell({
  variant,
  title,
  leader,
  leaderHint,
  children,
}: {
  variant: 'gold' | 'forest' | 'nightfall' | 'danger'
  title: string
  leader: string
  leaderHint?: string
  children: ReactNode
}) {
  return (
    <SignatureCard variant={variant} contentClassName="flex flex-col gap-3 px-4 pb-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
          {title}
        </div>
        <div className="text-foreground text-2xl font-semibold tabular-nums tracking-tight">
          {leader}
        </div>
        {leaderHint != null ? (
          <div className="text-muted-foreground text-xs leading-snug">{leaderHint}</div>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">{children}</div>
    </SignatureCard>
  )
}

export type ArchimedesScenarioMetricCardsProps = {
  data: ArchimedesSimulateResponse
  horizonMonths: number
  mode?: 'calculator' | 'planner'
}

export function ArchimedesScenarioMetricCards({
  data,
  horizonMonths,
  mode = 'calculator',
}: ArchimedesScenarioMetricCardsProps) {
  const baselineName = mode === 'calculator' ? 'Baseline' : 'Current Numbers'
  const entries: ScenarioEntry[] = [
    {
      id: 'base',
      name: baselineName,
      swatchClass: 'bg-foreground',
      sim: data.base,
      isBaseline: true,
    },
  ]
  if (mode === 'planner') {
    entries.push({
      id: 'max',
      name: 'Max Utilization',
      swatchClass: 'bg-forest-600',
      sim: data.maxUtilization,
      isBaseline: false,
    })
  }
  for (const scn of data.scenarios) {
    entries.push({
      id: scn.id,
      name: scn.name,
      swatchStyle: { backgroundColor: scn.color },
      sim: scn.sim,
      isBaseline: false,
    })
  }

  const bestCum = Math.max(...entries.map((e) => e.sim.cumRev))
  const bestAnnual = Math.max(...entries.map((e) => e.sim.finalAnnual))
  const bestDb = Math.max(...entries.map((e) => e.sim.finalDB))
  const anyCapped = entries.some((e) => e.sim.finalUtil >= 0.8 - 1e-9)
  const bestUtil = Math.max(...entries.map((e) => e.sim.finalUtil))

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCardShell
        variant="gold"
        title={`Cumulative revenue · ${horizonMonths} mo`}
        leader={fmt$k(bestCum)}
        leaderHint="Best across scenarios"
      >
        {entries.map((e) => (
          <ScenarioMetricRow
            key={`cum-${e.id}`}
            name={e.name}
            swatchClass={e.swatchClass}
            swatchStyle={e.swatchStyle}
            value={fmt$k(e.sim.cumRev)}
            delta={e.isBaseline ? null : relativeChange(data.base.cumRev, e.sim.cumRev)}
          />
        ))}
      </MetricCardShell>

      <MetricCardShell
        variant="forest"
        title={`Run rate at mo ${horizonMonths}`}
        leader={fmt$(bestAnnual)}
        leaderHint={`${fmt$(bestAnnual / 12)} / mo`}
      >
        {entries.map((e) => (
          <ScenarioMetricRow
            key={`rr-${e.id}`}
            name={e.name}
            swatchClass={e.swatchClass}
            swatchStyle={e.swatchStyle}
            value={fmt$(e.sim.finalAnnual)}
            delta={e.isBaseline ? null : relativeChange(data.base.finalAnnual, e.sim.finalAnnual)}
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
        leader={Math.round(bestDb).toLocaleString()}
        leaderHint="Active patients"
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
        leader={pct(bestUtil)}
        leaderHint={anyCapped ? 'At or above 80% target' : 'vs 80% target'}
      >
        {entries.map((e) => (
          <ScenarioMetricRow
            key={`util-${e.id}`}
            name={e.name}
            swatchClass={e.swatchClass}
            swatchStyle={e.swatchStyle}
            value={pct(e.sim.finalUtil)}
            delta={e.isBaseline ? null : relativeChange(data.base.finalUtil, e.sim.finalUtil)}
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
