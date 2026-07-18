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
import type { ArchimedesSimResult, ArchimedesSimulateResponse } from '@quiver/types'
import type { CSSProperties } from 'react'
import { fmt$, fmt$k, pct } from './format'

export type ArchimedesCompareTableProps = {
  data: ArchimedesSimulateResponse
  horizon: number
  activeId: string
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
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-destructive',
        )}
      >
        {delta == null ? '—' : (delta >= 0 ? '+' : '') + fmt$k(delta)}
      </TableCell>
      <TableCell className="text-right tabular-nums">{pct(sim.finalUtil)}</TableCell>
    </TableRow>
  )
}

export function ArchimedesCompareTable({ data, horizon, activeId }: ArchimedesCompareTableProps) {
  // Always show when full utilization differs or scenarios exist.
  const show =
    data.scenarios.length > 0 || Math.abs(data.fullUtilization.cumRev - data.base.cumRev) > 1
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
              <TableHead className="text-right">Δ vs current</TableHead>
              <TableHead className="text-right">Capacity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <CompareRow
              active={activeId === 'base' || activeId === 'actuals'}
              swatchClass="bg-foreground"
              name="Current Numbers"
              sim={data.base}
              delta={null}
            />
            <CompareRow
              active={activeId === 'full'}
              swatchClass="bg-emerald-600"
              name="Full Utilization"
              sim={data.fullUtilization}
              delta={data.fullUtilization.cumRev - data.base.cumRev}
            />
            {data.scenarios.map((scn) => (
              <CompareRow
                key={scn.id}
                active={activeId === scn.id}
                swatchStyle={{ backgroundColor: scn.color }}
                name={scn.name}
                sim={scn.sim}
                delta={scn.sim.cumRev - data.base.cumRev}
              />
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
