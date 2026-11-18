'use client'

import * as React from 'react'
import { Line, LineChart, useXAxisScale, useYAxisScale, XAxis, YAxis } from 'recharts'

import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

import {
  AUDIOGRAM_CLINICAL_ASPECT_RATIO,
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_FREQUENCY_DOMAIN,
  AUDIOGRAM_STATUS_MARKER_LANE_DB,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisTicks,
  audiogramPointCaption,
  formatAudiogramFrequencyTick,
  formatFrequencyHz,
  type AudiogramChartPoint,
  type AudiogramChartSeries,
  type AudiogramSpeechDot,
  type AudiogramSpeechThresholdPoint,
  type WithheldSplRow,
} from './audg-data.js'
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
import { AUDIOGRAM_CHART_MARGIN, audiogramHoverTooltipStyle } from './audiogram-chart-utils.js'
import { AudiogramSpeechDotsLayer } from './audiogram-speech-dots.js'

const FREQ_AXIS_ID = 'audiogram-frequency'
const DB_AXIS_ID = 'audiogram-intensity'

export type AudiogramChartProps = {
  series: AudiogramChartSeries[]
  className?: string
  /** When false, clears hover tooltip (e.g. dialog closed). */
  interactionEnabled?: boolean
  showSeverityBands?: boolean
  /** Optional count-the-dots speech energy overlay (in chart coordinates). */
  speechDots?: AudiogramSpeechDot[]
  /** Optional better-ear effective threshold curve (dB HL) for the dots overlay. */
  speechThresholdCurve?: AudiogramSpeechThresholdPoint[]
  /** Levels withheld from the dB HL series. Does not include the vendor token. */
  caption?: string
  /** SPL rows for the screen-reader table. They are absent from the dB HL table. */
  withheldSpl?: WithheldSplRow[]
}

type ChartDotProps = {
  cx?: number
  cy?: number
  payload?: AudiogramChartPoint
  stroke?: string
  seriesKey: string
  seriesLabel: string
  earSide: AudiogramChartSeries['earSide']
  muted?: boolean
}

// Recharts `dot` is a function, not a component.
// eslint-disable-next-line react-refresh/only-export-components -- dot callback
export function audiogramSeriesDot(series: AudiogramChartSeries) {
  return (props: Omit<ChartDotProps, 'seriesKey' | 'seriesLabel' | 'earSide' | 'muted'>) =>
    renderAudiogramSeriesDot(series, props)
}

// eslint-disable-next-line react-refresh/only-export-components -- dot callback
export function renderAudiogramSeriesDot(
  series: Pick<AudiogramChartSeries, 'key' | 'label' | 'earSide' | 'color' | 'muted'>,
  props: Omit<ChartDotProps, 'seriesKey' | 'seriesLabel' | 'earSide' | 'muted'>,
) {
  return (
    <ChartDot
      {...props}
      stroke={props.stroke ?? series.color}
      seriesKey={series.key}
      seriesLabel={series.label}
      earSide={series.earSide}
      muted={series.muted}
    />
  )
}

function ChartDot({
  cx,
  cy,
  payload,
  stroke,
  seriesKey,
  seriesLabel,
  earSide,
  muted = false,
}: ChartDotProps) {
  const registerTarget = useRegisterAudiogramHitTarget()
  const captureRef = React.useRef<SVGCircleElement>(null)
  const targetId = `${seriesKey}-${payload?.frequencyHz ?? 'na'}`

  React.useLayoutEffect(() => {
    const el = captureRef.current
    if (
      el == null ||
      payload == null ||
      payload.symbolKind === 'status_marker' ||
      payload.levelDb == null
    ) {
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
      ...(payload.converted === true
        ? { converted: true, conversionSource: payload.conversionSource }
        : {}),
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
    payload?.symbolKind,
    payload?.converted,
    payload?.conversionSource,
    registerTarget,
    seriesKey,
    seriesLabel,
    targetId,
  ])

  if (
    cx == null ||
    cy == null ||
    payload == null ||
    payload.symbolKind === 'status_marker' ||
    payload.levelDb == null
  ) {
    return null
  }
  const color = typeof stroke === 'string' ? stroke : '#000000'

  const symbol = (
    <AudiogramSymbol
      cx={cx}
      cy={cy}
      color={color}
      kind={payload.symbolKind}
      noResponse={payload.noResponse}
      converted={payload.converted}
      captureRef={captureRef}
    />
  )
  return muted ? <g opacity={0.55}>{symbol}</g> : symbol
}

function chartRenderKey(series: AudiogramChartSeries[]): string {
  return series
    .map((s) => `${s.key}:${s.points.map((p) => `${p.frequencyHz},${p.levelDb}`).join(';')}`)
    .join('|')
}

function AudiogramChartBody({
  series,
  className,
  interactionEnabled = true,
  showSeverityBands = false,
  speechDots,
  speechThresholdCurve,
  caption,
  withheldSpl = [],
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
    return config
  }, [series])

  const frequencyTicks = audiogramFrequencyAxisTicks()
  const dbHlTicks = audiogramDbHlAxisTicks()
  const renderKey = chartRenderKey(series)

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

  if (series.length === 0 && caption == null) {
    return <p className="text-muted-foreground text-sm">No threshold points to display.</p>
  }

  const tooltipStyle = audiogramHoverTooltipStyle(
    hoverHit,
    containerRef.current?.clientWidth ?? 400,
  )

  const seriesSummary = series.map((s) => s.label).join(', ')
  const ariaLabel =
    seriesSummary.length > 0 ? `Audiogram chart showing ${seriesSummary}` : 'Audiogram chart'
  const hasConvertedPoints = series.some((s) => s.points.some((p) => p.converted === true))
  const legendSeries = series.filter((s) => (s.legendLabel ?? s.label).trim().length > 0)

  return (
    <div
      ref={containerRef}
      data-audiogram-chart-root
      className="relative w-full"
      role="img"
      aria-label={ariaLabel}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <p className="sr-only">Intensity (dB HL)</p>
      {caption != null ? <p className="text-muted-foreground mb-2 text-xs">{caption}</p> : null}
      {legendSeries.length > 0 || hasConvertedPoints ? (
        <div
          data-audiogram-legend
          className="mb-1 flex min-h-5 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] leading-tight"
        >
          {legendSeries.map((s) => {
            const firstThreshold = s.points.find(
              (p) => p.symbolKind !== 'status_marker' && p.levelDb != null,
            )
            const displayLabel = s.legendLabel ?? s.label
            return (
              <span
                key={s.key}
                title={s.label}
                className={cn(
                  'inline-flex items-center gap-1 whitespace-nowrap',
                  s.muted ? 'text-muted-foreground' : 'font-medium',
                )}
                style={s.muted ? undefined : { color: s.color }}
              >
                <svg
                  aria-hidden
                  width={18}
                  height={14}
                  viewBox="0 0 18 14"
                  className="shrink-0"
                  opacity={s.muted ? 0.65 : 1}
                >
                  <line
                    x1={1}
                    y1={7}
                    x2={17}
                    y2={7}
                    stroke={s.color}
                    strokeWidth={s.muted ? 1.25 : 1.5}
                  />
                  {firstThreshold != null ? (
                    <g transform="translate(9 7) scale(0.75) translate(-9 -7)">
                      <AudiogramSymbol
                        cx={9}
                        cy={7}
                        color={s.color}
                        kind={firstThreshold.symbolKind}
                      />
                    </g>
                  ) : null}
                </svg>
                <span>{displayLabel}</span>
              </span>
            )
          })}
          {hasConvertedPoints ? (
            <span
              data-audiogram-converted-legend
              className="text-muted-foreground inline-flex items-center gap-1 whitespace-nowrap"
            >
              <svg aria-hidden width={14} height={14} viewBox="0 0 14 14" className="shrink-0">
                <circle
                  cx={7}
                  cy={7}
                  r={5.5}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.25}
                />
                <circle
                  cx={7}
                  cy={7}
                  r={2.25}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                />
              </svg>
              <span>converted from dB SPL</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <ChartContainer
        config={chartConfig}
        className={cn('max-h-[520px] min-h-[320px] w-full', className)}
        style={{ aspectRatio: AUDIOGRAM_CLINICAL_ASPECT_RATIO }}
        initialDimension={{ width: 480, height: 520 }}
      >
        {/*
          Keep accessibilityLayer off: Recharts' keyboard/focus layer conflicts with the
          custom nearest-point pointer tooltip (hit targets + AudiogramNearestTooltip).
          Non-visual access is provided via role="img", aria-label, and the sr-only table.
        */}
        <LineChart key={renderKey} accessibilityLayer={false} margin={AUDIOGRAM_CHART_MARGIN}>
          <XAxis
            xAxisId={FREQ_AXIS_ID}
            type="number"
            scale="log"
            dataKey="frequencyHz"
            domain={AUDIOGRAM_FREQUENCY_DOMAIN}
            allowDataOverflow
            ticks={frequencyTicks}
            tickFormatter={formatAudiogramFrequencyTick}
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
            label={{
              value: 'Intensity (dB HL)',
              angle: -90,
              position: 'insideLeft',
            }}
          />
          {showSeverityBands ? <AudiogramSeverityBands /> : null}
          <AudiogramGrid />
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
              strokeOpacity={s.muted ? 0.55 : 1}
              strokeWidth={s.muted ? 1.25 : 1.5}
              connectNulls={false}
              dot={audiogramSeriesDot(s)}
              activeDot={false}
              isAnimationActive={false}
            />
          ))}
          <AudiogramStatusMarkerLayer series={series} />
          <AudiogramSpeechDotsLayer
            speechDots={speechDots}
            speechThresholdCurve={speechThresholdCurve}
          />
        </LineChart>
      </ChartContainer>
      {tooltipStyle != null && hoverHit != null ? (
        <AudiogramNearestTooltip hit={hoverHit} style={tooltipStyle} />
      ) : null}
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Series</th>
            <th scope="col">Frequency (Hz)</th>
            <th scope="col">Level (dB HL)</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {series.flatMap((s) =>
            s.points.map((p) => {
              const caption = audiogramPointCaption(p)
              return (
                <tr key={`${s.key}-${p.frequencyHz}-${p.symbolKind}`}>
                  <td>{s.label}</td>
                  <td>{formatFrequencyHz(p.frequencyHz)}</td>
                  <td>{caption.levelText ?? ''}</td>
                  <td>{caption.statusText}</td>
                </tr>
              )
            }),
          )}
        </tbody>
      </table>
      {withheldSpl.length > 0 ? (
        <table className="sr-only">
          <caption>Levels withheld from the dB HL chart</caption>
          <thead>
            <tr>
              <th scope="col">Series</th>
              <th scope="col">Frequency (Hz)</th>
              <th scope="col">Level (dB SPL)</th>
            </tr>
          </thead>
          <tbody>
            {withheldSpl.map((row) => (
              <tr key={`${row.label}-${row.frequencyHz}-${row.levelDb}`}>
                <td>{row.label}</td>
                <td>{formatFrequencyHz(row.frequencyHz)}</td>
                <td>{row.levelDb}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function AudiogramStatusMarkerLayer({ series }: { series: AudiogramChartSeries[] }) {
  const xScale = useXAxisScale(FREQ_AXIS_ID)
  const yScale = useYAxisScale(DB_AXIS_ID)
  if (xScale == null || yScale == null) return null
  const y = yScale(AUDIOGRAM_STATUS_MARKER_LANE_DB)
  if (typeof y !== 'number' || !Number.isFinite(y)) return null

  return (
    <g aria-hidden className="audiogram-status-markers">
      {series.flatMap((s) =>
        s.points
          .filter((point) => point.symbolKind === 'status_marker')
          .map((point) => {
            const x = xScale(point.frequencyHz)
            if (typeof x !== 'number' || !Number.isFinite(x)) return null
            return (
              <AudiogramSymbol
                key={`${s.key}-${point.frequencyHz}-${point.statusLabel ?? point.status}`}
                cx={x}
                cy={y}
                color={s.color}
                kind="status_marker"
                label={point.statusLabel}
              />
            )
          }),
      )}
    </g>
  )
}

export function AudiogramChart(props: AudiogramChartProps) {
  return (
    <AudiogramHitTargetsProvider>
      <AudiogramChartBody {...props} />
    </AudiogramHitTargetsProvider>
  )
}
