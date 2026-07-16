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
import type { ArchimedesSimulateResponse } from '@quiver/types'
import { fmt$, fmt$k, pct } from './format'

export type ArchimedesCompareTableProps = {
  data: ArchimedesSimulateResponse
  horizon: number
  activeId: string
}

export function ArchimedesCompareTable({ data, horizon, activeId }: ArchimedesCompareTableProps) {
  if (data.scenarios.length === 0) return null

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
            <TableRow className={cn(activeId === 'base' && 'bg-muted/50')}>
              <TableCell>
                <span className="bg-foreground mr-2 inline-block size-2.5 rounded-full" />
                Current Numbers
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {fmt$(data.base.finalMonthly)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {fmt$(data.base.finalAnnual)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{fmt$k(data.base.cumRev)}</TableCell>
              <TableCell className="text-right">—</TableCell>
              <TableCell className="text-right tabular-nums">{pct(data.base.finalUtil)}</TableCell>
            </TableRow>
            {data.scenarios.map((scn) => {
              const d = scn.sim.cumRev - data.base.cumRev
              return (
                <TableRow key={scn.id} className={cn(activeId === scn.id && 'bg-muted/50')}>
                  <TableCell>
                    <span
                      className="mr-2 inline-block size-2.5 rounded-full"
                      style={{ backgroundColor: scn.color }}
                    />
                    {scn.name}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmt$(scn.sim.finalMonthly)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmt$(scn.sim.finalAnnual)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmt$k(scn.sim.cumRev)}</TableCell>
                  <TableCell
                    className={cn(
                      'text-right tabular-nums',
                      d >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive',
                    )}
                  >
                    {(d >= 0 ? '+' : '') + fmt$k(d)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {pct(scn.sim.finalUtil)}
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
