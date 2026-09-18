import { useMemo, useState } from 'react'
import type { FinancialDailyMoneyRow, FinancialKpiLedgerKind } from '@quiver/types'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from '@quiver/core-ui/components/charts'
import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { formatUsdFromCents } from '@/lib/format'
import { withRunningTotal } from '@/lib/financial/kpiDailySeries'

const CENTS_KEY: Record<FinancialKpiLedgerKind, keyof FinancialDailyMoneyRow> = {
  invoiced: 'invoicedCents',
  delivered: 'deliveredCents',
  collected: 'collectedCents',
}

const CHART_CONFIG = {
  dayCents: { label: 'That day', color: 'var(--metric-color)' },
  runningCents: { label: 'Running total', color: 'var(--foreground)' },
} satisfies ChartConfig

function formatDayLabel(date: string): string {
  const parts = date.split('-')
  const day = parts[2]
  return day != null ? String(Number.parseInt(day, 10)) : date
}

export function FinancialKpiMonthChart({
  daily,
  metric,
}: {
  daily: readonly FinancialDailyMoneyRow[]
  metric: FinancialKpiLedgerKind
}) {
  const points = useMemo(
    () =>
      withRunningTotal(
        daily.map((row) => ({ date: row.date, cents: String(row[CENTS_KEY[metric]]) })),
      ),
    [daily, metric],
  )
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const selected = points.find((p) => p.date === selectedDate) ?? points[points.length - 1]

  if (points.length === 0) return null

  return (
    <div className="mt-2 space-y-1 px-3.5">
      <ChartContainer
        config={CHART_CONFIG}
        className="aspect-auto h-32 w-full"
        initialDimension={{ width: 240, height: 128 }}
      >
        <ComposedChart
          data={points}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          onClick={(state) => {
            const label = state?.activeLabel
            if (typeof label === 'string') setSelectedDate(label)
          }}
        >
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            tickFormatter={formatDayLabel}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={16}
          />
          <YAxis hide domain={['auto', 'auto']} />
          <ReferenceLine y={0} stroke="var(--border)" />
          <Tooltip
            cursor={{ fill: 'color-mix(in oklch, var(--metric-color) 12%, transparent)' }}
            formatter={(value, name) => [
              formatUsdFromCents(typeof value === 'number' ? value : 0),
              name === 'runningCents' ? 'Running total' : 'That day',
            ]}
            labelFormatter={(label) => String(label)}
          />
          <Bar
            dataKey="dayCents"
            fill="var(--color-dayCents)"
            maxBarSize={8}
            isAnimationActive={false}
          />
          <Line
            dataKey="runningCents"
            type="monotone"
            stroke="var(--color-runningCents)"
            strokeWidth={1.5}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartContainer>
      {selected != null ? (
        <p className="text-muted-foreground text-[0.6875rem] tabular-nums">
          {selected.date}: {formatUsdFromCents(selected.dayCents)} that day ·{' '}
          {formatUsdFromCents(selected.runningCents)} running
        </p>
      ) : null}
    </div>
  )
}
