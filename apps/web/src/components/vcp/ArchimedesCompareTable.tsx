import { archimedesBaselineLabel } from '@/lib/archimedes/baselineLabel'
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
  ArchimedesPlannerSimulateResponse,
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import type { CSSProperties } from 'react'
import { fmt$, fmt$k, pct } from '@/lib/vcp/chartFormat'

export type ArchimedesCompareTableProps = {
  data: ArchimedesSimulateResponse | ArchimedesPlannerSimulateResponse
  scenarios: ArchimedesScenarioInput[]
  horizon: number
  activeId: string
  /** Calculator has no measured actuals → baseline row labeled "Baseline", no Max Utilization row. */
  mode?: 'calculator' | 'planner'
}

function CompareRow({
  active,
  swatchClass,
  swatchStyle,
  name,
  sim,
  delta,
}: {
  active: boolean
  swatchClass?: string
  swatchStyle?: CSSProperties
  name: string
  sim: ArchimedesSimResult
  delta: number | null
}) {
  return (
    <TableRow className={cn(active && 'bg-muted/50')}>
      <TableCell>
        <span
          className={cn('mr-2 inline-block size-2.5 rounded-full', swatchClass)}
          style={swatchStyle}
        />
        {name}
      </TableCell>
      <TableCell className="text-right tabular-nums">{fmt$(sim.finalMonthly)}</TableCell>
      <TableCell className="text-right tabular-nums">{fmt$(sim.finalAnnual)}</TableCell>
      <TableCell className="text-right tabular-nums">{fmt$k(sim.cumRev)}</TableCell>
      <TableCell
        className={cn(
          'text-right tabular-nums',
          delta == null
            ? undefined
            : delta >= 0
              ? 'text-forest-700 dark:text-forest-400'
              : 'text-destructive',
        )}
      >
        {delta == null ? '—' : (delta >= 0 ? '+' : '') + fmt$k(delta)}
      </TableCell>
      <TableCell className="text-right tabular-nums">{pct(sim.finalUtil)}</TableCell>
    </TableRow>
  )
}

export function ArchimedesCompareTable({
  data,
  scenarios,
  horizon,
  activeId,
  mode = 'planner',
}: ArchimedesCompareTableProps) {
  const showMax = mode !== 'calculator' && data.maxUtilization != null
  const baselineName = archimedesBaselineLabel(mode)
  // Calculator: only worth showing once there are scenarios to compare against the
  // baseline. Planner: also show when Max Utilization diverges from Current Actuals.
  const show = showMax
    ? data.scenarios.length > 0 ||
      Math.abs(data.maxUtilization!.cumRev - data.base.cumRev) > 1
    : data.scenarios.length > 0
  if (!show) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Compare all tabs</CardTitle>
        <p className="text-muted-foreground text-sm">
          Projected values at month {horizon}. The active tab is highlighted.
        </p>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tab</TableHead>
              <TableHead className="text-right">Monthly $</TableHead>
              <TableHead className="text-right">Annual $</TableHead>
              <TableHead className="text-right">Cumulative $ ({horizon}mo)</TableHead>
              <TableHead className="text-right">
                Δ vs {mode === 'calculator' ? 'baseline' : 'current'}
              </TableHead>
              <TableHead className="text-right">Capacity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <CompareRow
              active={activeId === 'base'}
              swatchClass="bg-foreground"
              name={baselineName}
              sim={data.base}
              delta={null}
            />
            {showMax ? (
              <CompareRow
                active={activeId === 'max'}
                swatchClass="bg-forest-600"
                name="Max Utilization"
                sim={data.maxUtilization!}
                delta={data.maxUtilization!.cumRev - data.base.cumRev}
              />
            ) : null}
            {data.scenarios.map((scn) => {
              const local = scenarios.find((s) => s.id === scn.id)
              return (
                <CompareRow
                  key={scn.id}
                  active={activeId === scn.id}
                  swatchStyle={local != null ? { backgroundColor: local.color } : undefined}
                  name={local?.name ?? scn.id}
                  sim={scn.sim}
                  delta={scn.sim.cumRev - data.base.cumRev}
                />
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
