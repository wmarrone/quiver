'use client'

import * as React from 'react'
import { Legend, Line, LineChart, XAxis, YAxis } from 'recharts'

import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

import {
  AUDIOGRAM_CLINICAL_ASPECT_RATIO,
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_FREQUENCY_DOMAIN,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisTicks,
  formatFrequencyHz,
  type AudiogramChartPoint,
  type AudiogramChartSeries,
} from './audg-data.js'
import { REM_GAIN_DOMAIN, REM_SPL_DOMAIN, type RemChartSeries } from './rems-data.js'

const REM_TARGET_STROKE_DASHARRAY = '8 5'
import {
  AudiogramHitTargetsProvider,
  findNearestRegisteredTarget,
  useAudiogramHitTargetsRef,
  useRegisterAudiogramHitTarget,
  type RegisteredHitTarget,
} from './audiogram-hit-targets.js'
import { AudiogramGrid } from './audiogram-grid.js'
import { AudiogramNearestTooltip } from './audiogram-nearest-tooltip.js'
import { AudiogramSeverityBands } from './audiogram-severity-bands.js'
import { AudiogramSymbol } from './audiogram-symbols.js'

const FREQ_AXIS_ID = 'audiogram-frequency'
const DB_AXIS_ID = 'audiogram-intensity'
const REM_AXIS_ID = 'rem-spl'
const REM_GAIN_AXIS_ID = 'rem-gain'

export type AudiogramChartProps = {
  series: AudiogramChartSeries[]
  /** Optional REM overlay (targets + actual curves) on a secondary dB SPL axis. */
  remSeries?: RemChartSeries[]
  className?: string
  /** When false, clears hover tooltip (e.g. dialog closed). */
  interactionEnabled?: boolean
  showSeverityBands?: boolean
}

type ChartDotProps = {
  cx?: number
  cy?: number
  payload?: AudiogramChartPoint
  stroke?: string
  seriesKey: string
  seriesLabel: string
  earSide: AudiogramChartSeries['earSide']
}

function ChartDot({ cx, cy, payload, stroke, seriesKey, seriesLabel, earSide }: ChartDotProps) {
  const registerTarget = useRegisterAudiogramHitTarget()
  const captureRef = React.useRef<SVGCircleElement>(null)
  const targetId = `${seriesKey}-${payload?.frequencyHz ?? 'na'}`

  React.useLayoutEffect(() => {
    const el = captureRef.current
    if (el == null || payload == null) {
      registerTarget(targetId, null)
      return
    }

    const container = el.closest('[data-audiogram-chart-root]') as HTMLElement | null
    if (container == null) {
      registerTarget(targetId, null)
      return
    }

    const elRect = el.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    const target: RegisteredHitTarget = {
      seriesKey,
      seriesLabel,
      earSide,
      frequencyHz: payload.frequencyHz,
      levelDb: payload.levelDb,
      status: payload.status,
      masked: payload.masked,
      containerX: elRect.left - containerRect.left + elRect.width / 2,
      containerY: elRect.top - containerRect.top + elRect.height / 2,
    }
    registerTarget(targetId, target)
    return () => registerTarget(targetId, null)
  }, [
    cx,
    cy,
    earSide,
    payload?.frequencyHz,
    payload?.levelDb,
    payload?.masked,
    payload?.status,
    registerTarget,
    seriesKey,
    seriesLabel,
    targetId,
  ])

  if (cx == null || cy == null || payload == null) return null
  const color = typeof stroke === 'string' ? stroke : '#000000'

  return (
    <AudiogramSymbol
      cx={cx}
      cy={cy}
      color={color}
      kind={payload.symbolKind}
      noResponse={payload.noResponse}
      captureRef={captureRef}
    />
  )
}

function chartRenderKey(series: AudiogramChartSeries[], remSeries: RemChartSeries[] = []): string {
  const audg = series
    .map((s) => `${s.key}:${s.points.map((p) => `${p.frequencyHz},${p.levelDb}`).join(';')}`)
    .join('|')
  const rem = remSeries
    .map((s) => `${s.key}:${s.points.map((p) => `${p.frequencyHz},${p.levelDb}`).join(';')}`)
    .join('|')
  return `${audg}::${rem}`
}

function AudiogramChartBody({
  series,
  remSeries = [],
  className,
  interactionEnabled = true,
  showSeverityBands = false,
}: AudiogramChartProps) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const targetsRef = useAudiogramHitTargetsRef()
  const [hoverHit, setHoverHit] = React.useState<RegisteredHitTarget | null>(null)

  React.useEffect(() => {
    if (!interactionEnabled) setHoverHit(null)
  }, [interactionEnabled])

  const chartConfig = React.useMemo(() => {
    const config: ChartConfig = {}
    for (const s of series) {
      config[s.key] = { label: s.label, color: s.color }
    }
    for (const s of remSeries) {
      config[s.key] = { label: s.label, color: s.color }
    }
    return config
  }, [series, remSeries])

  const frequencyTicks = audiogramFrequencyAxisTicks()
  const dbHlTicks = audiogramDbHlAxisTicks()
  const renderKey = chartRenderKey(series, remSeries)
  const hasRem = remSeries.length > 0
  const hasGainRem = remSeries.some((s) => s.valueUnit === 'gain')
  const hasAudiogram = series.length > 0

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!interactionEnabled || containerRef.current == null) return
      const rect = containerRef.current.getBoundingClientRect()
      const containerX = e.clientX - rect.left
      const containerY = e.clientY - rect.top
      const hit = findNearestRegisteredTarget(targetsRef.current, containerX, containerY)
      setHoverHit(hit)
    },
    [interactionEnabled, targetsRef],
  )

  const onPointerLeave = React.useCallback(() => {
    setHoverHit(null)
  }, [])

  if (!hasAudiogram && !hasRem) {
    return <p className="text-muted-foreground text-sm">No threshold points to display.</p>
  }

  const tooltipStyle =
    hoverHit != null
      ? {
          left: Math.min(
            hoverHit.containerX + 12,
            (containerRef.current?.clientWidth ?? 400) - 200,
          ),
          top: Math.max(hoverHit.containerY - 8, 4),
        }
      : null

  return (
    <div
      ref={containerRef}
      data-audiogram-chart-root
      className="relative w-full"
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <ChartContainer
        config={chartConfig}
        className={cn('max-h-[520px] min-h-[320px] w-full', className)}
        style={{ aspectRatio: AUDIOGRAM_CLINICAL_ASPECT_RATIO }}
        initialDimension={{ width: 480, height: 520 }}
      >
        <LineChart
          key={renderKey}
          accessibilityLayer={false}
          margin={{
            top: 28,
            right: hasRem ? 52 : 20,
            bottom: 24,
            left: hasGainRem ? 88 : 48,
          }}
        >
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
            width={44}
            hide={!hasAudiogram}
            label={
              hasAudiogram
                ? {
                    value: 'Intensity (dB HL)',
                    angle: -90,
                    position: 'insideLeft',
                  }
                : undefined
            }
          />
          {hasGainRem ? (
            <YAxis
              yAxisId={REM_GAIN_AXIS_ID}
              orientation="left"
              type="number"
              scale="linear"
              domain={REM_GAIN_DOMAIN}
              allowDataOverflow
              width={36}
              label={{
                value: 'Insertion gain (dB)',
                angle: -90,
                position: 'insideLeft',
                offset: 10,
              }}
            />
          ) : null}
          {hasRem ? (
            <YAxis
              yAxisId={REM_AXIS_ID}
              orientation="right"
              type="number"
              scale="linear"
              domain={REM_SPL_DOMAIN}
              allowDataOverflow
              width={44}
              label={{
                value: 'Sound Pressure (dB SPL)',
                angle: 90,
                position: 'insideRight',
              }}
            />
          ) : null}
          {showSeverityBands ? <AudiogramSeverityBands /> : null}
          <AudiogramGrid />
          <Legend
            verticalAlign="top"
            content={({ payload }) => {
              if (payload == null || payload.length === 0) return null
              return (
                <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1">
                  {payload.map((entry) => {
                    const remSeriesEntry = remSeries.find((s) => s.label === entry.value)
                    const isTarget = remSeriesEntry?.kind === 'target'
                    const color = typeof entry.color === 'string' ? entry.color : '#64748b'
                    return (
                      <li
                        key={String(entry.value)}
                        className="text-foreground flex items-center gap-1.5 text-xs"
                      >
                        <svg width={20} height={8} aria-hidden className="shrink-0">
                          <line
                            x1={0}
                            y1={4}
                            x2={20}
                            y2={4}
                            stroke={color}
                            strokeWidth={isTarget ? 1.5 : 2.5}
                            strokeDasharray={isTarget ? REM_TARGET_STROKE_DASHARRAY : undefined}
                          />
                        </svg>
                        <span>{entry.value}</span>
                      </li>
                    )
                  })}
                </ul>
              )
            }}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              xAxisId={FREQ_AXIS_ID}
              yAxisId={DB_AXIS_ID}
              data={s.points}
              type="linear"
              dataKey="levelDb"
              name={s.label}
              stroke={s.color}
              strokeWidth={1.5}
              connectNulls
              dot={(props) => (
                <ChartDot
                  {...props}
                  stroke={s.color}
                  seriesKey={s.key}
                  seriesLabel={s.label}
                  earSide={s.earSide}
                />
              )}
              activeDot={false}
              isAnimationActive={false}
            />
          ))}
          {remSeries.map((s) => (
            <Line
              key={s.key}
              xAxisId={FREQ_AXIS_ID}
              yAxisId={s.valueUnit === 'gain' ? REM_GAIN_AXIS_ID : REM_AXIS_ID}
              data={s.points}
              type="linear"
              dataKey="levelDb"
              name={s.label}
              stroke={s.color}
              strokeWidth={s.kind === 'target' ? 1.5 : 2.5}
              strokeDasharray={s.kind === 'target' ? REM_TARGET_STROKE_DASHARRAY : undefined}
              connectNulls
              dot={
                s.showSymbols === false
                  ? false
                  : (props) => (
                      <circle cx={props.cx} cy={props.cy} r={3} fill={s.color} stroke={s.color} />
                    )
              }
              activeDot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
      {hoverHit != null && tooltipStyle != null ? (
        <AudiogramNearestTooltip hit={hoverHit} style={tooltipStyle} />
      ) : null}
    </div>
  )
}

export function AudiogramChart(props: AudiogramChartProps) {
  return (
    <AudiogramHitTargetsProvider>
      <AudiogramChartBody {...props} />
    </AudiogramHitTargetsProvider>
  )
}
