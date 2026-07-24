import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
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
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import type { ArchimedesSimulateResponse } from '@quiver/types'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from '@quiver/core-ui/components/charts'
import { useMemo } from 'react'
import { fmt$, fmt$k } from './format'

export type ArchimedesChartMode = 'cumRev' | 'revenue' | 'DB'

export type ArchimedesProjectionChartProps = {
  data: ArchimedesSimulateResponse
  horizon: 12 | 24 | 36 | 60
  onHorizonChange: (h: 12 | 24 | 36 | 60) => void
  chartMode: ArchimedesChartMode
  onChartModeChange: (mode: ArchimedesChartMode) => void
  activeId: string
  /** Calculator has no measured actuals → baseline line labeled "Baseline", no Full Utilization. */
  mode?: 'calculator' | 'planner'
}

const CURRENT_COLOR = 'var(--foreground)'

export function ArchimedesProjectionChart({
  data,
  horizon,
  onHorizonChange,
  chartMode,
  onChartModeChange,
  activeId,
  mode = 'planner',
}: ArchimedesProjectionChartProps) {
  const showFull = mode !== 'calculator'
  const baselineLabel = mode === 'calculator' ? 'Baseline' : 'Current Numbers'

  const chartData = useMemo(() => {
    const rows: Array<Record<string, number>> = []
    const len = data.base.series.length
    for (let i = 0; i < len; i++) {
      const row: Record<string, number> = { month: i + 1 }
      row.current = data.base.series[i]![chartMode]
      if (showFull) row.full = data.fullUtilization.series[i]![chartMode]
      for (const scn of data.scenarios) {
        row[scn.id] = scn.sim.series[i]![chartMode]
      }
      rows.push(row)
    }
    return rows
  }, [data, chartMode, showFull])

  const chartConfig = useMemo(() => {
    const config: ChartConfig = {
      current: { label: baselineLabel, color: CURRENT_COLOR },
    }
    if (showFull) {
      config.full = { label: 'Full Utilization', color: 'var(--color-emerald-600, #059669)' }
    }
    for (const scn of data.scenarios) {
      config[scn.id] = { label: scn.name, color: scn.color }
    }
    return config
  }, [data.scenarios, showFull, baselineLabel])

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>Projection over time</CardTitle>
        <Select
          value={String(horizon)}
          onValueChange={(v) => onHorizonChange(Number.parseInt(v, 10) as 12 | 24 | 36 | 60)}
        >
          <SelectTrigger size="sm" className="w-[8.5rem]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="12">12 months</SelectItem>
            <SelectItem value="24">24 months</SelectItem>
            <SelectItem value="36">36 months</SelectItem>
            <SelectItem value="60">60 months</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={chartMode}
          onValueChange={(v) => {
            if (v === 'cumRev' || v === 'revenue' || v === 'DB') onChartModeChange(v)
          }}
        >
          <ToggleGroupItem value="cumRev">Cumulative $</ToggleGroupItem>
          <ToggleGroupItem value="revenue">Monthly $</ToggleGroupItem>
          <ToggleGroupItem value="DB">Database</ToggleGroupItem>
        </ToggleGroup>

        <ChartContainer config={chartConfig} className="aspect-auto h-[258px] w-full">
          <LineChart data={chartData} margin={{ top: 6, right: 10, left: 6, bottom: 5 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={6} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={52}
              tickFormatter={(v: number) => (chartMode === 'DB' ? String(Math.round(v)) : fmt$k(v))}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(value) => {
                    const n = typeof value === 'number' ? value : Number(value)
                    return chartMode === 'DB'
                      ? `${Math.round(n).toLocaleString()} patients`
                      : fmt$(n)
                  }}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            <Line
              type="monotone"
              dataKey="current"
              stroke="var(--color-current)"
              strokeWidth={activeId === 'base' || activeId === 'actuals' ? 3.2 : 2}
              dot={false}
            />
            {showFull ? (
              <Line
                type="monotone"
                dataKey="full"
                stroke="var(--color-full)"
                strokeWidth={activeId === 'full' ? 3.2 : 2}
                strokeDasharray={activeId === 'full' ? undefined : '4 3'}
                dot={false}
              />
            ) : null}
            {data.scenarios.map((scn) => (
              <Line
                key={scn.id}
                type="monotone"
                dataKey={scn.id}
                stroke={`var(--color-${scn.id})`}
                strokeWidth={activeId === scn.id ? 3.2 : 2}
                dot={false}
              />
            ))}
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
