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

export type TrendLineChartTooltipExtra = {
  label: string
  value: string
}

export type TrendLineChartPoint = {
  xLabel: string
  value: number
  /** Optional second series value (e.g. month-over-month change). */
  secondaryValue?: number | null
  /** Tooltip-only rows (not plotted). */
  tooltipExtras?: readonly TrendLineChartTooltipExtra[]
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

type TooltipPayloadItem = {
  dataKey?: string | number
  name?: string
  value?: number | string | null
  color?: string
  type?: string
  payload?: TrendLineChartPoint & Record<string, unknown>
}

function TrendTooltipWithExtras({
  active,
  payload,
  valueLabel,
  secondaryValueLabel,
  formatPrimary,
  formatSecondary,
}: {
  active?: boolean
  payload?: ReadonlyArray<TooltipPayloadItem>
  valueLabel: string
  secondaryValueLabel?: string
  formatPrimary: (value: number) => string
  formatSecondary: (value: number) => string
}) {
  if (!active || payload == null || payload.length === 0) return null

  const point = payload[0]?.payload
  const extras = point?.tooltipExtras ?? []
  const seriesItems = payload.filter((item) => item.type !== 'none')

  return (
    <div className="border-border/50 bg-background grid min-w-32 items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl">
      {point?.xLabel != null ? <div className="font-medium">{point.xLabel}</div> : null}
      <div className="grid gap-1.5">
        {seriesItems.map((item, index) => {
          const key = String(item.dataKey ?? item.name ?? 'value')
          const isSecondary = key === SECONDARY_VALUE_KEY
          const label = isSecondary ? (secondaryValueLabel ?? item.name) : valueLabel
          const value = item.value
          const format = isSecondary ? formatSecondary : formatPrimary
          return (
            <div key={index} className="flex w-full items-center gap-2">
              <div
                className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ backgroundColor: item.color }}
                aria-hidden
              />
              <span className="text-muted-foreground flex-1">{label}</span>
              {value != null ? (
                <span className="text-foreground font-mono font-medium tabular-nums">
                  {typeof value === 'number' ? format(value) : String(value)}
                </span>
              ) : null}
            </div>
          )
        })}
        {extras.map((extra) => (
          <div key={extra.label} className="flex w-full items-center gap-2">
            <div className="h-2.5 w-2.5 shrink-0" aria-hidden />
            <span className="text-muted-foreground flex-1">{extra.label}</span>
            <span className="text-foreground font-mono font-medium tabular-nums">
              {extra.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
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
  const hasTooltipExtras = data.some((point) => (point.tooltipExtras?.length ?? 0) > 0)
  const formatPrimary = (value: number) => value.toLocaleString()
  const formatSecondary = secondaryFormatTooltipValue ?? formatSignedChange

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
            formatTooltipValue: formatSecondary,
          },
        }
      : {}),
  } satisfies ChartConfig

  const chartData = data.map((point) => ({
    xLabel: point.xLabel,
    [VALUE_KEY]: point.value,
    ...(showSecondary ? { [SECONDARY_VALUE_KEY]: point.secondaryValue ?? null } : {}),
    ...(point.tooltipExtras != null ? { tooltipExtras: point.tooltipExtras } : {}),
  }))

  const ariaLabel = showSecondary
    ? `Trend chart of ${valueLabel} and ${secondaryValueLabel}`
    : `Trend chart of ${valueLabel}`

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
    <div role="img" aria-label={ariaLabel} className={cn('w-full', className)}>
      <ChartContainer config={chartConfig} className="h-[260px] w-full">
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
          <ChartTooltip
            content={
              hasTooltipExtras ? (
                <TrendTooltipWithExtras
                  valueLabel={valueLabel}
                  secondaryValueLabel={secondaryValueLabel}
                  formatPrimary={formatPrimary}
                  formatSecondary={formatSecondary}
                />
              ) : (
                <ChartTooltipContent />
              )
            }
          />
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
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">{valueLabel}</th>
            {showSecondary ? <th scope="col">{secondaryValueLabel}</th> : null}
          </tr>
        </thead>
        <tbody>
          {data.map((point) => (
            <tr key={point.xLabel}>
              <td>{point.xLabel}</td>
              <td>{formatPrimary(point.value)}</td>
              {showSecondary ? (
                <td>
                  {point.secondaryValue != null ? formatSecondary(point.secondaryValue) : '—'}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
