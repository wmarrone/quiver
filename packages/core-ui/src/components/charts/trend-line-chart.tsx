'use client'

import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

export type TrendLineChartPoint = {
  xLabel: string
  value: number
  /** Optional second series value (e.g. month-over-month change). */
  secondaryValue?: number | null
}

export type TrendLineChartProps = {
  data: TrendLineChartPoint[]
  valueLabel?: string
  secondaryValueLabel?: string
  secondaryFormatTooltipValue?: (value: number) => string
  /**
   * When true, plot the secondary series on the left Y-axis (same scale as
   * the primary). Use for comparable units (e.g. private vs TPA counts).
   * Default false keeps a right-axis scale (e.g. decline rate %).
   */
  secondarySharesLeftAxis?: boolean
  className?: string
}

const VALUE_KEY = 'value'
const SECONDARY_VALUE_KEY = 'secondaryValue'

function formatSignedChange(value: number): string {
  const formatted = value.toLocaleString()
  return value > 0 ? `+${formatted}` : formatted
}

export function TrendLineChart({
  data,
  valueLabel = 'Value',
  secondaryValueLabel,
  secondaryFormatTooltipValue,
  secondarySharesLeftAxis = false,
  className,
}: TrendLineChartProps) {
  const showSecondary = secondaryValueLabel != null
  const secondaryYAxisId = secondarySharesLeftAxis ? 'left' : 'right'

  const chartConfig = {
    [VALUE_KEY]: {
      label: valueLabel,
      color: 'var(--chart-1)',
    },
    ...(showSecondary
      ? {
          [SECONDARY_VALUE_KEY]: {
            label: secondaryValueLabel,
            color: 'var(--chart-2)',
            formatTooltipValue: secondaryFormatTooltipValue ?? formatSignedChange,
          },
        }
      : {}),
  } satisfies ChartConfig

  const chartData = data.map((point) => ({
    xLabel: point.xLabel,
    [VALUE_KEY]: point.value,
    ...(showSecondary ? { [SECONDARY_VALUE_KEY]: point.secondaryValue ?? null } : {}),
  }))

  if (chartData.length === 0) {
    return (
      <div
        className={cn(
          'text-muted-foreground flex h-[200px] items-center justify-center text-sm',
          className,
        )}
      >
        No data to display.
      </div>
    )
  }

  return (
    <ChartContainer config={chartConfig} className={cn('h-[260px] w-full', className)}>
      <LineChart
        data={chartData}
        margin={{ left: 8, right: showSecondary ? 8 : 8, top: 8, bottom: 0 }}
      >
        <CartesianGrid vertical={false} horizontal syncWithTicks yAxisId="left" />
        <XAxis
          dataKey="xLabel"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          interval="preserveStartEnd"
        />
        <YAxis
          yAxisId="left"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={48}
        />
        {showSecondary && !secondarySharesLeftAxis ? (
          <YAxis
            yAxisId="right"
            orientation="right"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            width={48}
          />
        ) : null}
        <ChartTooltip content={<ChartTooltipContent />} />
        {showSecondary ? <ChartLegend content={<ChartLegendContent />} /> : null}
        <Line
          yAxisId="left"
          type="monotone"
          dataKey={VALUE_KEY}
          stroke={`var(--color-${VALUE_KEY})`}
          strokeWidth={2}
          dot={{ r: 3 }}
        />
        {showSecondary ? (
          <Line
            yAxisId={secondaryYAxisId}
            type="monotone"
            dataKey={SECONDARY_VALUE_KEY}
            stroke={`var(--color-${SECONDARY_VALUE_KEY})`}
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={{ r: 3 }}
            connectNulls={false}
          />
        ) : null}
      </LineChart>
    </ChartContainer>
  )
}
