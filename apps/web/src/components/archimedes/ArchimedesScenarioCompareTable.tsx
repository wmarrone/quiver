import { fmt$, fmt$k, pct } from '@/components/archimedes/format'
import {
  finalRevPerHourFromSim,
  formatRelativeChangePct,
  relativeChange,
  relativeChangeTone,
} from '@/components/vcp/vcpBreakoutMetrics'
import { dbGrowthKind, dbNowFromSim, type DbGrowthKind } from '@/components/vcp/vcpDbGrowth'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesInputs,
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import type { CSSProperties } from 'react'

export type ArchimedesScenarioCompareTableProps = {
  data: ArchimedesSimulateResponse
  base: ArchimedesInputs
  scenarios: ArchimedesScenarioInput[]
  horizonMonths: number
  mode?: 'calculator' | 'planner'
  /** When false, hide Current Actuals row (e.g. actuals still loading). Default true for planner. */
  showActualsRow?: boolean
}

type CompareRow = {
  id: string
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  sim: ArchimedesSimResult
  inputs: ArchimedesInputs
  /** Em-dash Δ% (baseline / current numbers / actuals). */
  isBaselineDelta: boolean
}

function toneClass(tone: 'up' | 'down' | 'flat'): string {
  if (tone === 'up') return 'text-forest'
  if (tone === 'down') return 'text-destructive'
  return 'text-muted-foreground'
}

function ChangePctCell({ change }: { change: number | null }) {
  if (change == null) {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <span className={cn('font-semibold tabular-nums', toneClass(relativeChangeTone(change)))}>
      {formatRelativeChangePct(change)}
    </span>
  )
}

function GrowthCell({ kind }: { kind: DbGrowthKind }) {
  if (kind === 'growing') {
    return (
      <span className="text-forest inline-flex items-center justify-end gap-1 font-semibold">
        <TrendingUp className="size-3.5 shrink-0" aria-hidden />
        Growing
      </span>
    )
  }
  if (kind === 'shrinking') {
    return (
      <span className="text-destructive inline-flex items-center justify-end gap-1 font-semibold">
        <TrendingDown className="size-3.5 shrink-0" aria-hidden />
        Shrinking
      </span>
    )
  }
  return (
    <span className="text-muted-foreground inline-flex items-center justify-end gap-1 font-medium">
      <Minus className="size-3.5 shrink-0" aria-hidden />
      Flat
    </span>
  )
}

function resolveInputs(
  base: ArchimedesInputs,
  scenario: ArchimedesScenarioInput | null,
): ArchimedesInputs {
  if (scenario == null) return base
  return { ...base, ...scenario.vals } as ArchimedesInputs
}

function fmtInputPct(v: number): string {
  return `${Math.round(v)}%`
}

export function ArchimedesScenarioCompareTable({
  data,
  base,
  scenarios,
  horizonMonths,
  mode = 'calculator',
  showActualsRow = mode === 'planner',
}: ArchimedesScenarioCompareTableProps) {
  const baselineName = mode === 'calculator' ? 'Baseline' : 'Current Numbers'
  const baselineSim = data.base
  const baselineRph = finalRevPerHourFromSim(baselineSim)

  const rows: CompareRow[] = []
  if (mode === 'planner' && showActualsRow) {
    rows.push({
      id: 'actuals',
      name: 'Current Actuals',
      swatchClass: 'bg-foreground',
      sim: data.base,
      inputs: base,
      isBaselineDelta: true,
    })
  }
  rows.push({
    id: 'base',
    name: baselineName,
    swatchClass: 'bg-foreground',
    sim: data.base,
    inputs: base,
    isBaselineDelta: true,
  })
  if (mode === 'planner') {
    rows.push({
      id: 'max',
      name: 'Max Utilization',
      swatchClass: 'bg-forest-600',
      sim: data.maxUtilization,
      inputs: { ...base, usedHours: Math.max(0, base.availableHours) },
      isBaselineDelta: false,
    })
  }
  for (const scn of data.scenarios) {
    const scenario = scenarios.find((s) => s.id === scn.id) ?? null
    rows.push({
      id: scn.id,
      name: scn.name,
      swatchStyle: { backgroundColor: scn.color },
      sim: scn.sim,
      inputs: resolveInputs(base, scenario),
      isBaselineDelta: false,
    })
  }

  return (
    <Card>
      <CardHeader className="space-y-0 pb-2">
        <CardTitle className="text-base">Compare scenarios</CardTitle>
        <p className="text-muted-foreground text-sm">All scenarios at month {horizonMonths}.</p>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead rowSpan={2} className="min-w-36 align-bottom">
                Scenario
              </TableHead>
              <TableHead rowSpan={2} className="text-right align-bottom">
                Cum. $ ({horizonMonths}mo)
              </TableHead>
              <TableHead colSpan={2} className="border-border border-x text-center font-semibold">
                Final annual
              </TableHead>
              <TableHead colSpan={2} className="border-border border-x text-center font-semibold">
                $/hour
              </TableHead>
              <TableHead rowSpan={2} className="text-right align-bottom">
                Util
              </TableHead>
              <TableHead rowSpan={2} className="text-right align-bottom">
                Trend
              </TableHead>
              <TableHead
                rowSpan={2}
                className="text-right align-bottom"
                title="New opps wasted / mo"
              >
                Waste
              </TableHead>
              <TableHead rowSpan={2} className="text-right align-bottom">
                Decline
              </TableHead>
              <TableHead rowSpan={2} className="text-right align-bottom">
                Close
              </TableHead>
            </TableRow>
            <TableRow className="hover:bg-transparent">
              <TableHead className="border-border border-l text-right font-medium">Value</TableHead>
              <TableHead
                className="border-border border-r text-right font-medium"
                title="vs baseline"
              >
                Δ%
              </TableHead>
              <TableHead className="border-border border-l text-right font-medium">Value</TableHead>
              <TableHead
                className="border-border border-r text-right font-medium"
                title="vs baseline"
              >
                Δ%
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const rph = finalRevPerHourFromSim(row.sim)
              const annualChange = row.isBaselineDelta
                ? null
                : relativeChange(baselineSim.finalAnnual, row.sim.finalAnnual)
              const rphChange =
                row.isBaselineDelta || baselineRph == null || rph == null
                  ? null
                  : relativeChange(baselineRph, rph)
              const growth = dbGrowthKind(dbNowFromSim(row.sim), row.sim.finalDB)
              return (
                <TableRow key={row.id}>
                  <TableCell>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={cn('size-2.5 shrink-0 rounded-full', row.swatchClass)}
                        style={row.swatchStyle}
                        aria-hidden
                      />
                      <span className="font-medium">{row.name}</span>
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmt$k(row.sim.cumRev)}</TableCell>
                  <TableCell className="border-border border-l text-right tabular-nums">
                    {fmt$(row.sim.finalAnnual)}
                  </TableCell>
                  <TableCell className="border-border border-r text-right">
                    <ChangePctCell change={annualChange} />
                  </TableCell>
                  <TableCell className="border-border border-l text-right tabular-nums">
                    {rph != null ? fmt$(rph) : '—'}
                  </TableCell>
                  <TableCell className="border-border border-r text-right">
                    <ChangePctCell change={rphChange} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {pct(row.sim.finalUtil)}
                  </TableCell>
                  <TableCell className="text-right">
                    <GrowthCell kind={growth} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Math.round(row.sim.wastedNow).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmtInputPct(row.inputs.declineRate)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmtInputPct(row.inputs.closeRate)}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
