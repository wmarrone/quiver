import { definitionById } from '@quiver/definitions'
import { archimedesBaselineLabel } from '@/lib/archimedes/baselineLabel'
import { finalRevPerHourFromSim } from '@/lib/archimedes/breakoutMetrics'
import { formatRelativeChangePct, relativeChange, relativeChangeTone } from '@/lib/format'
import { fmt$, fmt$k, pct } from '@/lib/vcp/chartFormat'
import { dbGrowthKind, dbNowFromSim, type DbGrowthKind } from '@/lib/archimedes/dbGrowth'
import { Card, CardContent, CardHeader } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
  type TableEdge,
} from '@quiver/core-ui/components/ui/table'
import { groupEdge, groupSpans } from '@quiver/core-ui/lib/tableGroups'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesInputs,
  ArchimedesPlannerSimulateResponse,
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import { useMemo, type CSSProperties, type ReactNode } from 'react'

export type ArchimedesScenarioCompareTableProps = {
  data: ArchimedesSimulateResponse | ArchimedesPlannerSimulateResponse
  base: ArchimedesInputs
  scenarios: ArchimedesScenarioInput[]
  horizonMonths: number
  mode?: 'calculator' | 'planner'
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

type CompareColKey =
  | 'cum'
  | 'annual'
  | 'annualDelta'
  | 'rph'
  | 'rphDelta'
  | 'util'
  | 'patients'
  | 'trend'
  | 'waste'
  | 'demandPp'
  | 'demandTpa'
  | 'closePp'
  | 'closeTpa'
  | 'atpPp'
  | 'atpTpa'
  | 'decline'
  | 'repurchase'

type CompareCol = {
  key: CompareColKey
  label: string
  /** null = standalone column (rowSpan 2); string = grouped band. */
  group: string | null
  title?: string
}

function compareColumns(horizonMonths: number): CompareCol[] {
  return [
    { key: 'cum', label: `Cum. $ (${horizonMonths}mo)`, group: null },
    { key: 'annual', label: 'Value', group: 'Final annual' },
    { key: 'annualDelta', label: 'Δ%', group: 'Final annual', title: 'vs baseline' },
    { key: 'rph', label: 'Value', group: '$/hour' },
    { key: 'rphDelta', label: 'Δ%', group: '$/hour', title: 'vs baseline' },
    { key: 'util', label: 'Util', group: null },
    { key: 'patients', label: 'Patients', group: 'Database' },
    { key: 'trend', label: 'Trend', group: 'Database' },
    { key: 'waste', label: 'Waste', group: 'Opportunities', title: 'New opps wasted / mo' },
    {
      key: 'demandPp',
      label: 'PP',
      group: 'Opportunities',
      title: `${definitionById('vcp.avail-new').label} / mo`,
    },
    {
      key: 'demandTpa',
      label: 'TPA',
      group: 'Opportunities',
      title: `${definitionById('vcp.tpa-new').label} / mo`,
    },
    { key: 'closePp', label: 'PP', group: 'Close' },
    { key: 'closeTpa', label: 'TPA', group: 'Close' },
    {
      key: 'atpPp',
      label: 'Private',
      group: 'ATP',
      title: definitionById('vcp.private-atp').label,
    },
    { key: 'atpTpa', label: 'TPA fit', group: 'ATP', title: 'TPA fitting fee' },
    { key: 'decline', label: 'Decline', group: 'Retention' },
    {
      key: 'repurchase',
      label: 'Repurchase',
      group: 'Retention',
      title: definitionById('vcp.repurchase-rate-monthly').label,
    },
  ]
}

function colGroupKey(col: CompareCol): string {
  return col.group ?? `__${col.key}`
}

function colEdge(cols: CompareCol[], index: number): TableEdge {
  if (cols[index]?.group == null) return 'none'
  return groupEdge(cols, index, colGroupKey)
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

function cellValue(
  key: CompareColKey,
  row: CompareRow,
  baselineSim: ArchimedesSimResult,
  baselineRph: number | null,
): { node: ReactNode; title?: string } {
  const rph = finalRevPerHourFromSim(row.sim)
  const annualChange = row.isBaselineDelta
    ? null
    : relativeChange(baselineSim.finalAnnual, row.sim.finalAnnual)
  const rphChange =
    row.isBaselineDelta || baselineRph == null || rph == null
      ? null
      : relativeChange(baselineRph, rph)
  const growth = dbGrowthKind(dbNowFromSim(row.sim), row.sim.finalDB)
  const tpaOn = row.inputs.tpaEnabled !== false

  switch (key) {
    case 'cum':
      return { node: fmt$k(row.sim.cumRev) }
    case 'annual':
      return { node: fmt$(row.sim.finalAnnual) }
    case 'annualDelta':
      return { node: <ChangePctCell change={annualChange} /> }
    case 'rph':
      return { node: rph != null ? fmt$(rph) : '—' }
    case 'rphDelta':
      return { node: <ChangePctCell change={rphChange} /> }
    case 'util':
      return { node: pct(row.sim.finalUtil) }
    case 'patients':
      return { node: Math.round(row.sim.finalDB).toLocaleString() }
    case 'trend':
      return { node: <GrowthCell kind={growth} /> }
    case 'waste':
      return { node: Math.round(row.sim.wastedNow).toLocaleString() }
    case 'demandPp':
      return { node: Math.round(row.sim.availNewResolved).toLocaleString() }
    case 'demandTpa':
      return {
        node: tpaOn ? Math.round(row.sim.tpaNewResolved).toLocaleString() : '—',
      }
    case 'closePp':
      return { node: fmtInputPct(row.inputs.closeRate) }
    case 'closeTpa':
      return { node: tpaOn ? fmtInputPct(row.inputs.tpaCloseRate) : '—' }
    case 'atpPp':
      return { node: fmt$(row.inputs.atp) }
    case 'atpTpa':
      return { node: tpaOn ? fmt$(row.inputs.tpaFitFee) : '—' }
    case 'decline':
      return { node: fmtInputPct(row.inputs.declineRate) }
    case 'repurchase':
      return { node: `${row.inputs.repurchaseRate.toFixed(1)}%` }
  }
}

export function ArchimedesScenarioCompareTable({
  data,
  base,
  scenarios,
  horizonMonths,
  mode = 'calculator',
}: ArchimedesScenarioCompareTableProps) {
  const baselineName = archimedesBaselineLabel(mode)
  const baselineSim = data.base
  const baselineRph = finalRevPerHourFromSim(baselineSim)
  const columns = useMemo(() => compareColumns(horizonMonths), [horizonMonths])
  const spans = useMemo(() => groupSpans(columns, colGroupKey), [columns])
  const groupedColumns = useMemo(() => columns.filter((c) => c.group != null), [columns])

  const maxUtil = data.maxUtilization
  const maxInputs: ArchimedesInputs | null =
    maxUtil == null
      ? null
      : {
          ...base,
          availNew: maxUtil.availNewResolved,
          tpaNew: maxUtil.tpaNewResolved,
          usedHours: maxUtil.usedHoursResolved,
        }

  const rows: CompareRow[] = []
  rows.push({
    id: 'base',
    name: baselineName,
    swatchClass: 'bg-foreground',
    sim: data.base,
    inputs: base,
    isBaselineDelta: true,
  })
  if (mode === 'planner' && maxUtil != null && maxInputs != null) {
    rows.push({
      id: 'max',
      name: 'Max Utilization',
      swatchClass: 'bg-forest-600',
      sim: maxUtil,
      inputs: maxInputs,
      isBaselineDelta: false,
    })
  }
  for (const scn of data.scenarios) {
    const scenario = scenarios.find((s) => s.id === scn.id) ?? null
    rows.push({
      id: scn.id,
      name: scenario?.name ?? scn.id,
      swatchStyle: scenario != null ? { backgroundColor: scenario.color } : undefined,
      sim: scn.sim,
      inputs: resolveInputs(base, scenario),
      isBaselineDelta: false,
    })
  }

  return (
    <Card>
      <CardHeader className="space-y-0 pb-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <div className="text-foreground text-sm font-semibold tracking-tight">
            Compare scenarios
          </div>
          <div className="text-muted-foreground text-xs leading-snug">
            All scenarios at month {horizonMonths}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <Table className="min-w-max">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead rowSpan={2} size="compact" className="min-w-36 align-bottom">
                Scenario
              </TableHead>
              {spans.map((span) => {
                if (span.group.startsWith('__')) {
                  const col = columns.find((c) => colGroupKey(c) === span.group)
                  if (col == null) return null
                  return (
                    <TableHead
                      key={col.key}
                      rowSpan={2}
                      size="compact"
                      align="right"
                      className="align-bottom"
                      title={col.title}
                    >
                      {col.label}
                    </TableHead>
                  )
                }
                return (
                  <TableGroupHead key={span.group} colSpan={span.span}>
                    {span.group}
                  </TableGroupHead>
                )
              })}
            </TableRow>
            <TableRow className="hover:bg-transparent">
              {groupedColumns.map((col) => {
                const index = columns.findIndex((c) => c.key === col.key)
                return (
                  <TableHead
                    key={col.key}
                    size="compact"
                    align="right"
                    edge={colEdge(columns, index)}
                    title={col.title}
                  >
                    {col.label}
                  </TableHead>
                )
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell size="compact">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className={cn('size-2.5 shrink-0 rounded-full', row.swatchClass)}
                      style={row.swatchStyle}
                      aria-hidden
                    />
                    <span className="font-medium">{row.name}</span>
                  </span>
                </TableCell>
                {columns.map((col, index) => {
                  const { node, title } = cellValue(col.key, row, baselineSim, baselineRph)
                  return (
                    <TableCell
                      key={col.key}
                      size="compact"
                      align="right"
                      edge={colEdge(columns, index)}
                      className="tabular-nums"
                      title={title ?? col.title}
                    >
                      {node}
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
