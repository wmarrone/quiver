import { archimedesBaselineLabel } from '@/lib/archimedes/baselineLabel'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@quiver/core-ui/components/ui/chart'
import { Card, CardContent, CardHeader } from '@quiver/core-ui/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import type { ArchimedesPlannerSimulateResponse, ArchimedesScenarioInput, ArchimedesSimulateResponse } from '@quiver/types'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from '@quiver/core-ui/components/charts'
import { useMemo } from 'react'
import { fmt$, fmt$k } from '@/lib/vcp/chartFormat'

export type ArchimedesChartMode = 'cumRev' | 'revenue' | 'DB'

export type ArchimedesProjectionChartProps = {
  data: ArchimedesSimulateResponse | ArchimedesPlannerSimulateResponse
  scenarios: ArchimedesScenarioInput[]
  chartMode: ArchimedesChartMode
  onChartModeChange: (mode: ArchimedesChartMode) => void
  /** Calculator has no measured actuals → baseline line labeled "Baseline", no Max Utilization. */
  mode?: 'calculator' | 'planner'
}

const CURRENT_COLOR = 'var(--foreground)'

export function ArchimedesProjectionChart({
  data,
  scenarios,
  chartMode,
  onChartModeChange,
  mode = 'planner',
}: ArchimedesProjectionChartProps) {
  const showMax = mode !== 'calculator' && data.maxUtilization != null
  const baselineLabel = archimedesBaselineLabel(mode)

  const chartData = useMemo(() => {
    const rows: Array<Record<string, number>> = []
    const len = data.base.series.length
    for (let i = 0; i < len; i++) {
      const row: Record<string, number> = { month: i + 1 }
      row.current = data.base.series[i]![chartMode]
      if (showMax) row.max = data.maxUtilization!.series[i]![chartMode]
      for (const scn of data.scenarios) {
        row[scn.id] = scn.sim.series[i]![chartMode]
      }
      rows.push(row)
    }
    return rows
  }, [data, chartMode, showMax])

  const chartConfig = useMemo(() => {
    const config: ChartConfig = {
      current: { label: baselineLabel, color: CURRENT_COLOR },
    }
    if (showMax) {
      config.max = { label: 'Max Utilization', color: 'var(--color-forest-600)' }
    }
    for (const scn of data.scenarios) {
      const local = scenarios.find((s) => s.id === scn.id)
      config[scn.id] = {
        label: local?.name ?? scn.id,
        color: local?.color ?? CURRENT_COLOR,
      }
    }
    return config
  }, [data.scenarios, scenarios, showMax, baselineLabel])

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <div className="text-foreground text-sm font-semibold tracking-tight">
            Projection over time
          </div>
          <div className="text-muted-foreground text-xs leading-snug">All scenarios</div>
        </div>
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
      </CardHeader>
      <CardContent>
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
              strokeWidth={2}
              dot={false}
            />
            {showMax ? (
              <Line
                type="monotone"
                dataKey="max"
                stroke="var(--color-max)"
                strokeWidth={2}
                strokeDasharray="4 3"
                dot={false}
              />
            ) : null}
            {data.scenarios.map((scn) => (
              <Line
                key={scn.id}
                type="monotone"
                dataKey={scn.id}
                stroke={`var(--color-${scn.id})`}
                strokeWidth={2}
                dot={false}
              />
            ))}
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
