'use client'

import * as React from 'react'
import { CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts'

import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

import {
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_FREQUENCY_DOMAIN,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisTicks,
  formatFrequencyHz,
  type AudiogramChartSeries,
} from './audg-data.js'

const FREQ_AXIS_ID = 'audiogram-frequency'
const DB_AXIS_ID = 'audiogram-intensity'

export type AudiogramChartProps = {
  series: AudiogramChartSeries[]
  className?: string
}

type EarMarkerProps = {
  cx?: number
  cy?: number
  stroke?: string
  symbol?: AudiogramChartSeries['symbol']
}

function EarMarker({ cx, cy, stroke, symbol = 'circle' }: EarMarkerProps) {
  if (cx == null || cy == null) return null
  const color = typeof stroke === 'string' ? stroke : '#000000'
  const strokeWidth = 2

  if (symbol === 'cross') {
    return (
      <g stroke={color} strokeWidth={strokeWidth} strokeLinecap="round">
        <line x1={cx - 5} y1={cy - 5} x2={cx + 5} y2={cy + 5} />
        <line x1={cx - 5} y1={cy + 5} x2={cx + 5} y2={cy - 5} />
      </g>
    )
  }
  if (symbol === 'square') {
    return (
      <rect
        x={cx - 4}
        y={cy - 4}
        width={8}
        height={8}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
      />
    )
  }
  return <circle cx={cx} cy={cy} r={4} fill="none" stroke={color} strokeWidth={strokeWidth} />
}

function AudiogramTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{
    name?: string
    payload?: {
      frequencyHz?: number
      levelDb?: number
      status?: string
      masked?: boolean
    }
  }>
}) {
  if (!active || payload == null || payload.length === 0) return null
  const point = payload[0]?.payload
  if (point == null) return null

  return (
    <div className="border-border/50 bg-background rounded-lg border px-2.5 py-1.5 text-xs shadow-xl">
      <p className="font-medium">{payload[0]?.name}</p>
      <p className="text-muted-foreground mt-1">
        {point.frequencyHz != null ? formatFrequencyHz(point.frequencyHz) : '—'} Hz ·{' '}
        {point.levelDb != null ? `${point.levelDb} dB HL` : '—'}
      </p>
      {point.status != null ? (
        <p className="text-muted-foreground mt-0.5">Status: {point.status}</p>
      ) : null}
      {point.masked === true ? <p className="text-muted-foreground mt-0.5">Masked</p> : null}
    </div>
  )
}

function chartRenderKey(series: AudiogramChartSeries[]): string {
  return series
    .map((s) => `${s.key}:${s.points.map((p) => `${p.frequencyHz},${p.levelDb}`).join(';')}`)
    .join('|')
}

export function AudiogramChart({ series, className }: AudiogramChartProps) {
  const chartConfig = React.useMemo(() => {
    const config: ChartConfig = {}
    for (const s of series) {
      config[s.key] = { label: s.label, color: s.color }
    }
    return config
  }, [series])

  const frequencyTicks = audiogramFrequencyAxisTicks()
  const dbHlTicks = audiogramDbHlAxisTicks()
  const renderKey = chartRenderKey(series)

  if (series.length === 0) {
    return <p className="text-muted-foreground text-sm">No threshold points to display.</p>
  }

  return (
    <ChartContainer
      config={chartConfig}
      className={cn('aspect-[4/3] max-h-[440px] min-h-[320px] w-full', className)}
      initialDimension={{ width: 520, height: 390 }}
    >
      <LineChart key={renderKey} margin={{ top: 12, right: 20, bottom: 24, left: 16 }}>
        <CartesianGrid stroke="#999" strokeOpacity={0.35} />
        <XAxis
          xAxisId={FREQ_AXIS_ID}
          type="number"
          scale="log"
          dataKey="frequencyHz"
          domain={AUDIOGRAM_FREQUENCY_DOMAIN}
          allowDataOverflow
          ticks={frequencyTicks}
          tickFormatter={(v) => formatFrequencyHz(Number(v))}
          label={{
            value: 'Frequency (Hz)',
            position: 'insideBottom',
            offset: -12,
          }}
        />
        <YAxis
          yAxisId={DB_AXIS_ID}
          type="number"
          scale="linear"
          reversed
          domain={AUDIOGRAM_DB_HL_DOMAIN}
          allowDataOverflow
          ticks={dbHlTicks}
          interval={0}
          label={{
            value: 'Intensity (dB HL)',
            angle: -90,
            position: 'insideLeft',
          }}
        />
        <Tooltip content={<AudiogramTooltip />} />
        <Legend
          verticalAlign="top"
          formatter={(value) => <span className="text-foreground text-xs">{value}</span>}
        />
        {series.map((s) => (
          <Line
            key={s.key}
            xAxisId={FREQ_AXIS_ID}
            yAxisId={DB_AXIS_ID}
            data={s.points.map((p) => ({ ...p, symbol: s.symbol }))}
            type="linear"
            dataKey="levelDb"
            name={s.label}
            stroke={s.color}
            strokeWidth={1.5}
            connectNulls
            dot={(props) => (
              <EarMarker cx={props.cx} cy={props.cy} stroke={s.color} symbol={s.symbol} />
            )}
            activeDot={{ r: 6 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  )
}
