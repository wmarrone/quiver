'use client'

import * as React from 'react'
import { Line, LineChart, useXAxisScale, useYAxisScale, XAxis, YAxis } from 'recharts'

import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

import type { AudgDataV1 } from '@quiver/types'

import {
  AUDIOGRAM_CLINICAL_ASPECT_RATIO,
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_FREQUENCY_MAX_HZ,
  AUDIOGRAM_STATUS_MARKER_LANE_DB,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisConfig,
  audiogramPointCaption,
  formatAudiogramFrequencyTick,
  formatFrequencyHz,
  toChartSeries,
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
import {
  AUDIOGRAM_CHART_MARGIN,
  AUDIOGRAM_DB_AXIS_ID,
  AUDIOGRAM_EAR_OVERLAP_OFFSET_PX,
  AUDIOGRAM_FREQ_AXIS_ID,
  audiogramHoverTooltipStyle,
} from './audiogram-chart-utils.js'
import { AudiogramComfortLayer } from './audiogram-comfort-layer.js'
import { comfortSeriesFromAudg, type AudiogramComfortSeries } from './audiogram-comfort-series.js'
import {
  ALL_ON_AUDIOGRAM_DISPLAY_KEY,
  AUDIOGRAM_DISPLAY_KEY_IDS,
  presentAudiogramEntries,
  thresholdEarsForDisplay,
  type AudiogramDisplayKey,
  type AudiogramDisplayKeyId,
} from './audiogram-display-key.js'
import { AudiogramDisplayLegend } from './audiogram-display-legend.js'
import { AudiogramSpeechTable } from './audiogram-speech-table.js'
import { AudiogramSpeechDotsLayer } from './audiogram-speech-dots.js'

export type AudiogramChartProps = {
  series?: AudiogramChartSeries[]
  /** When set, threshold series, comfort marks, the speech table, and the legend come from this record. */
  audg?: AudgDataV1 | null
  /**
   * With `audg`, builds the threshold series from the audiogram after the display key has been
   * applied (for example the per-condition ASI overlays). Defaults to `toChartSeries`. Keep the
   * callback stable; it is a dependency of the series memo.
   */
  buildThresholdSeries?: (audg: AudgDataV1) => AudiogramChartSeries[]
  displayKeyPreset?: AudiogramDisplayKey
  /** Bumps when a view reopens so the legend returns to the preset. */
  viewGeneration?: number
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
  overlappingSfPoints?: ReadonlySet<string>
}

function sfOverlapKey(frequencyHz: number, levelDb: number): string {
  return `${frequencyHz}:${levelDb}`
}

function overlappingSfPointKeys(series: AudiogramChartSeries[]): Set<string> {
  const leftKeys = new Set<string>()
  const rightKeys = new Set<string>()
  for (const item of series) {
    if (item.earSide !== 'left' && item.earSide !== 'right') continue
    const target = item.earSide === 'left' ? leftKeys : rightKeys
    for (const point of item.points) {
      if (point.symbolKind !== 'sf' || point.levelDb == null) continue
      target.add(sfOverlapKey(point.frequencyHz, point.levelDb))
    }
  }
  const overlapping = new Set<string>()
  for (const key of leftKeys) {
    if (rightKeys.has(key)) overlapping.add(key)
  }
  return overlapping
}

type RechartsDotProps = Omit<
  ChartDotProps,
  'seriesKey' | 'seriesLabel' | 'earSide' | 'muted' | 'overlappingSfPoints'
>

// Recharts `dot` is a function, not a component.
// eslint-disable-next-line react-refresh/only-export-components -- dot callback
export function audiogramSeriesDot(
  series: AudiogramChartSeries,
  overlappingSfPoints?: ReadonlySet<string>,
) {
  return (props: RechartsDotProps) => renderAudiogramSeriesDot(series, props, overlappingSfPoints)
}

// eslint-disable-next-line react-refresh/only-export-components -- dot callback
export function renderAudiogramSeriesDot(
  series: Pick<AudiogramChartSeries, 'key' | 'label' | 'earSide' | 'color' | 'muted'>,
  props: RechartsDotProps,
  overlappingSfPoints?: ReadonlySet<string>,
) {
  return (
    <ChartDot
      {...props}
      stroke={props.stroke ?? series.color}
      seriesKey={series.key}
      seriesLabel={series.label}
      earSide={series.earSide}
      muted={series.muted}
      overlappingSfPoints={overlappingSfPoints}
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
  overlappingSfPoints,
}: ChartDotProps) {
  const registerTarget = useRegisterAudiogramHitTarget()
  const captureRef = React.useRef<SVGCircleElement>(null)
  const targetId = `${seriesKey}-${payload?.frequencyHz ?? 'na'}`
  const sfOffset =
    payload != null &&
    payload.symbolKind === 'sf' &&
    payload.levelDb != null &&
    overlappingSfPoints?.has(sfOverlapKey(payload.frequencyHz, payload.levelDb))
      ? earSide === 'right'
        ? -AUDIOGRAM_EAR_OVERLAP_OFFSET_PX
        : earSide === 'left'
          ? AUDIOGRAM_EAR_OVERLAP_OFFSET_PX
          : 0
      : 0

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
    registerTarget,
    seriesKey,
    seriesLabel,
    sfOffset,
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
      cx={cx + sfOffset}
      cy={cy}
      color={color}
      kind={payload.symbolKind}
      earSide={earSide}
      noResponse={payload.noResponse}
      captureRef={captureRef}
    />
  )
  return muted ? <g opacity={0.55}>{symbol}</g> : symbol
}

function maxPlottedFrequencyHz(
  series: AudiogramChartSeries[],
  comfortSeries: AudiogramComfortSeries[],
): number {
  let maxHz = 0
  for (const s of series) {
    for (const p of s.points) {
      if (
        Number.isFinite(p.frequencyHz) &&
        p.frequencyHz <= AUDIOGRAM_FREQUENCY_MAX_HZ &&
        p.frequencyHz > maxHz
      ) {
        maxHz = p.frequencyHz
      }
    }
  }
  for (const s of comfortSeries) {
    for (const p of s.points) {
      if (
        p.levelDb != null &&
        Number.isFinite(p.frequencyHz) &&
        p.frequencyHz <= AUDIOGRAM_FREQUENCY_MAX_HZ &&
        p.frequencyHz > maxHz
      ) {
        maxHz = p.frequencyHz
      }
    }
  }
  return maxHz
}

function chartRenderKey(series: AudiogramChartSeries[], maxDomainHz: number): string {
  const seriesKey = series
    .map((s) => `${s.key}:${s.points.map((p) => `${p.frequencyHz},${p.levelDb}`).join(';')}`)
    .join('|')
  return `${maxDomainHz}|${seriesKey}`
}

type AudiogramChartBodyProps = AudiogramChartProps & {
  series: AudiogramChartSeries[]
  comfortSeries?: AudiogramComfortSeries[]
  belowChart?: React.ReactNode
}

function AudiogramChartBody({
  series,
  comfortSeries = [],
  belowChart = null,
  className,
  interactionEnabled = true,
  showSeverityBands = false,
  speechDots,
  speechThresholdCurve,
  caption,
  withheldSpl = [],
}: AudiogramChartBodyProps) {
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

  const frequencyAxis = audiogramFrequencyAxisConfig(maxPlottedFrequencyHz(series, comfortSeries))
  const dbHlTicks = audiogramDbHlAxisTicks()
  const renderKey = chartRenderKey(series, frequencyAxis.domain[1])
  const overlappingSfPoints = React.useMemo(() => overlappingSfPointKeys(series), [series])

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

  const showPlot = series.length > 0 || comfortSeries.length > 0 || caption != null
  if (!showPlot && belowChart == null) {
    return <p className="text-muted-foreground text-sm">No threshold points to display.</p>
  }
  if (!showPlot) return <div>{belowChart}</div>

  const tooltipStyle = audiogramHoverTooltipStyle(
    hoverHit,
    containerRef.current?.clientWidth ?? 400,
  )

  const seriesSummary = series.map((s) => s.label).join(', ')
  const ariaLabel =
    seriesSummary.length > 0 ? `Audiogram chart showing ${seriesSummary}` : 'Audiogram chart'
  const legendSeries = series.filter((s) => (s.legendLabel ?? s.label).trim().length > 0)

  return (
    <>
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
        {legendSeries.length > 0 ? (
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
                      <g transform="translate(9 7) scale(0.65) translate(-9 -7)">
                        <AudiogramSymbol
                          cx={9}
                          cy={7}
                          color={s.color}
                          kind={firstThreshold.symbolKind}
                          offsetBc={false}
                        />
                      </g>
                    ) : null}
                  </svg>
                  <span>{displayLabel}</span>
                </span>
              )
            })}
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
              xAxisId={AUDIOGRAM_FREQ_AXIS_ID}
              type="number"
              scale="log"
              dataKey="frequencyHz"
              domain={frequencyAxis.domain}
              padding={{ left: 16, right: 16 }}
              allowDataOverflow
              ticks={frequencyAxis.ticks}
              tickFormatter={formatAudiogramFrequencyTick}
              label={{
                value: 'Frequency (Hz)',
                position: 'insideBottom',
                offset: -12,
              }}
            />
            <YAxis
              yAxisId={AUDIOGRAM_DB_AXIS_ID}
              type="number"
              scale="linear"
              reversed
              domain={AUDIOGRAM_DB_HL_DOMAIN}
              padding={{ top: 12, bottom: 18 }}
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
            <AudiogramGrid
              octaveTicks={frequencyAxis.octaveTicks}
              interOctaveTicks={frequencyAxis.interOctaveTicks}
            />
            {series.map((s) => (
              <Line
                key={s.key}
                xAxisId={AUDIOGRAM_FREQ_AXIS_ID}
                yAxisId={AUDIOGRAM_DB_AXIS_ID}
                data={s.points}
                type="linear"
                dataKey="levelDb"
                name={s.label}
                stroke={s.color}
                strokeOpacity={s.muted ? 0.55 : 1}
                strokeWidth={s.muted ? 1.25 : 1.5}
                connectNulls={false}
                dot={audiogramSeriesDot(s, overlappingSfPoints)}
                activeDot={false}
                isAnimationActive={false}
              />
            ))}
            <AudiogramStatusMarkerLayer series={series} />
            <AudiogramComfortLayer series={comfortSeries} />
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
      {belowChart}
    </>
  )
}

function AudiogramStatusMarkerLayer({ series }: { series: AudiogramChartSeries[] }) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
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

function useAudiogramDisplayKey(
  preset: AudiogramDisplayKey | undefined,
  viewGeneration: number | undefined,
) {
  const [displayKey, setDisplayKey] = React.useState(preset ?? ALL_ON_AUDIOGRAM_DISPLAY_KEY)
  React.useEffect(() => {
    setDisplayKey(preset ?? ALL_ON_AUDIOGRAM_DISPLAY_KEY)
  }, [preset, viewGeneration])
  const toggle = React.useCallback((id: AudiogramDisplayKeyId) => {
    setDisplayKey((current) => ({ ...current, [id]: !current[id] }))
  }, [])
  return { displayKey, toggle }
}

function AudiogramKeyedChart({ audg, ...props }: AudiogramChartProps & { audg: AudgDataV1 }) {
  const { displayKey, toggle } = useAudiogramDisplayKey(
    props.displayKeyPreset,
    props.viewGeneration,
  )
  const present = React.useMemo(() => presentAudiogramEntries(audg), [audg])
  const { buildThresholdSeries } = props
  const series = React.useMemo(
    () => (buildThresholdSeries ?? toChartSeries)(thresholdEarsForDisplay(audg, displayKey)),
    [audg, displayKey, buildThresholdSeries],
  )
  const comfortSeries = React.useMemo(
    () => comfortSeriesFromAudg(audg, displayKey),
    [audg, displayKey],
  )
  const supplemental = AUDIOGRAM_DISPLAY_KEY_IDS.some((id) => present[id])
  return (
    <AudiogramHitTargetsProvider>
      <AudiogramChartBody
        {...props}
        series={series}
        comfortSeries={comfortSeries}
        belowChart={
          supplemental ? (
            <>
              <AudiogramDisplayLegend present={present} displayKey={displayKey} onToggle={toggle} />
              <AudiogramSpeechTable audg={audg} displayKey={displayKey} />
            </>
          ) : undefined
        }
      />
    </AudiogramHitTargetsProvider>
  )
}

export function AudiogramChart(props: AudiogramChartProps) {
  if (props.audg != null) return <AudiogramKeyedChart {...props} audg={props.audg} />
  return (
    <AudiogramHitTargetsProvider>
      <AudiogramChartBody {...props} series={props.series ?? []} />
    </AudiogramHitTargetsProvider>
  )
}
