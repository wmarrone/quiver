import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@quiver/core-ui/components/ui/chart'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ArchimedesSensitivityRow } from '@quiver/types'
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from '@quiver/core-ui/components/charts'
import { fmt$, fmt$k } from './format'

export type ArchimedesSensitivitySectionProps = {
  raw: ArchimedesSensitivityRow[]
  adjusted: ArchimedesSensitivityRow[]
  tornadoPct: 5 | 10 | 20
  onTornadoPctChange: (pct: 5 | 10 | 20) => void
  horizon: number
  activeName: string
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
}

const rawConfig = {
  impact: { label: 'Raw impact', color: 'var(--primary)' },
} satisfies ChartConfig

const adjConfig = {
  adjusted: { label: 'Priority score', color: 'var(--chart-2)' },
} satisfies ChartConfig

export function ArchimedesSensitivitySection({
  raw,
  adjusted,
  tornadoPct,
  onTornadoPctChange,
  horizon,
  activeName,
  diffLabels,
}: ArchimedesSensitivitySectionProps) {
  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex items-start gap-3">
        <div className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold">
          2
        </div>
        <div>
          <h2 className="text-lg font-semibold">Which levers move the needle most?</h2>
          <p className="text-muted-foreground text-sm">
            Ranked for the active tab — {activeName}. Each lever is improved on its own, holding
            everything else fixed.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="max-w-xl">
            <CardTitle className="sr-only">Sensitivity</CardTitle>
            <p className="text-muted-foreground text-sm">
              Bars show the extra {horizon}-month cumulative revenue from improving each lever,
              holding everything else fixed. Capped levers show little or no impact when capacity is
              full.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-xs">Improve each lever by</span>
            <Select
              value={String(tornadoPct)}
              onValueChange={(v) => onTornadoPctChange(Number.parseInt(v, 10) as 5 | 10 | 20)}
            >
              <SelectTrigger size="sm" className="w-[5.5rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="5">5%</SelectItem>
                <SelectItem value="10">10%</SelectItem>
                <SelectItem value="20">20%</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <div className="mb-1 text-center text-sm font-semibold">Raw revenue impact</div>
              <ChartContainer config={rawConfig} className="aspect-auto h-[300px] w-full">
                <BarChart
                  data={raw}
                  layout="vertical"
                  margin={{ top: 5, right: 18, left: 8, bottom: 5 }}
                >
                  <CartesianGrid horizontal={false} />
                  <XAxis type="number" tickFormatter={(v: number) => fmt$k(v)} />
                  <YAxis type="category" dataKey="label" width={130} tick={{ fontSize: 11 }} />
                  <ChartTooltip
                    content={<ChartTooltipContent formatter={(v) => fmt$(Number(v))} />}
                  />
                  <Bar dataKey="impact" radius={2}>
                    {raw.map((r) => (
                      <Cell
                        key={r.key}
                        fill={r.impact >= 0 ? 'var(--primary)' : 'var(--destructive)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </div>
            <div>
              <div className="mb-1 text-center text-sm font-semibold">
                Effort-adjusted priority (impact ÷ difficulty)
              </div>
              <ChartContainer config={adjConfig} className="aspect-auto h-[300px] w-full">
                <BarChart
                  data={adjusted}
                  layout="vertical"
                  margin={{ top: 5, right: 18, left: 8, bottom: 5 }}
                >
                  <CartesianGrid horizontal={false} />
                  <XAxis type="number" tickFormatter={(v: number) => fmt$k(v)} />
                  <YAxis type="category" dataKey="label" width={130} tick={{ fontSize: 11 }} />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(v) => `${fmt$(Number(v))} per difficulty pt`}
                      />
                    }
                  />
                  <Bar dataKey="adjusted" radius={2}>
                    {adjusted.map((r) => (
                      <Cell
                        key={r.key}
                        fill={r.adjusted >= 0 ? 'var(--chart-2)' : 'var(--destructive)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </div>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lever (most worthwhile first)</TableHead>
                <TableHead className="text-right">Raw impact</TableHead>
                <TableHead className="text-right">Difficulty</TableHead>
                <TableHead className="text-right">Priority score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {adjusted.map((r) => (
                <TableRow key={r.key}>
                  <TableCell>{r.label}</TableCell>
                  <TableCell
                    className={cn(
                      'text-right tabular-nums',
                      r.impact >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive',
                    )}
                  >
                    {(r.impact >= 0 ? '+' : '') + fmt$k(r.impact)}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.diff} — {diffLabels[r.diff as 1 | 2 | 3 | 4 | 5]}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmt$k(r.adjusted)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-muted-foreground text-xs">
            Difficulty is set in Difficulty settings and applies to every tab.
          </p>
        </CardContent>
      </Card>
    </section>
  )
}
