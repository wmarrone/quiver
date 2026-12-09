'use client'

import * as React from 'react'
import { Line, LineChart, XAxis, YAxis } from 'recharts'

import { ChartContainer, type ChartConfig } from '@quiver/core-ui/components/ui/chart'
import { cn } from '@quiver/core-ui/lib/utils'

import type { AudgDataV1 } from '@quiver/types'

import {
  AUDIOGRAM_CLINICAL_ASPECT_RATIO,
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_FREQUENCY_MAX_HZ,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisConfig,
  audiogramPointCaption,
  formatAudiogramFrequencyTick,
  formatFrequencyHz,
  isAidedHearingInstrumentCondition,
  toChartSeries,
  type AudiogramChartPoint,
  type AudiogramChartSeries,
  type AudiogramSpeechDot,
  type AudiogramSpeechThresholdPoint,
  type AudiogramSymbolKind,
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
  AudiogramNoResponseArrowsLayer,
  AudiogramStatusMarkerLayer,
  AudiogramStatusSummary,
  AudiogramThresholdLinesLayer,
} from './audiogram-chart-layers.js'
import {
  AUDIOGRAM_CHART_MARGIN,
  AUDIOGRAM_DB_AXIS_ID,
  AUDIOGRAM_FREQ_AXIS_ID,
  AUDIOGRAM_STATUS_STRIP_ROW_HEIGHT_PX,
  audiogramHoverTooltipStyle,
  overlappingThresholdPointKeys,
  thresholdPointOverlapOffsetPx,
} from './audiogram-chart-utils.js'
import { AudiogramComfortLayer } from './audiogram-comfort-layer.js'
import {
  comfortSeriesFromAudg,
  comfortStatusMarkersFromAudg,
  type AudiogramComfortSeries,
  type AudiogramComfortStatusMarker,
} from './audiogram-comfort-series.js'
import { buildAudiogramStatusMarkerLayout } from './audiogram-status-markers.js'
import {
  ALL_ON_AUDIOGRAM_DISPLAY_KEY,
  AUDIOGRAM_CHART_FILTER_IDS,
  AUDIOGRAM_DISPLAY_KEY_IDS,
  chartFilterFromDisplayKey,
  comfortDisplayKeyFromChartFilter,
  filterAudgForChart,
  presentAudiogramChartFilters,
  presentAudiogramEntries,
  thresholdEarsForDisplay,
  type AudiogramChartFilter,
  type AudiogramChartFilterId,
  type AudiogramDisplayKey,
  type AudiogramDisplayKeyId,
  type AudiogramEarView,
} from './audiogram-display-key.js'
import { AudiogramChartKeyPanel, AudiogramDisplayLegend } from './audiogram-display-legend.js'
import { AudiogramMaskingTable } from './audiogram-masking-table.js'
import { AudiogramSpeechTable } from './audiogram-speech-table.js'
import { AudiogramSpeechDotsLayer } from './audiogram-speech-dots.js'

export type AudiogramChartLayout = 'stacked' | 'split'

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
  /** Stacked (default, for cards) or split (chart left, key panel right on desktop). */
  layout?: AudiogramChartLayout
  /** Explicit key panel mode: 'chart' (3-way ear + split masked/unmasked) or 'legacy' (QVR-68 14 toggles). Defaults to 'chart' in split layout and 'legacy' in stacked layout. */
  keyMode?: 'legacy' | 'chart'
  /** Optional metadata block placed in the key panel in split mode or below the chart when stacked. */
  sideFooter?: React.ReactNode
}

type ChartDotProps = {
  cx?: number
  cy?: number
  payload?: AudiogramChartPoint
  stroke?: string
  seriesKey: string
  seriesLabel: string
  earSide: AudiogramChartSeries['earSide']
  aided?: boolean
  muted?: boolean
  overlappingEarPoints?: ReadonlySet<string>
  suppressNoResponseArrow?: boolean
}

type RechartsDotProps = Omit<
  ChartDotProps,
  | 'seriesKey'
  | 'seriesLabel'
  | 'earSide'
  | 'aided'
  | 'muted'
  | 'overlappingEarPoints'
  | 'suppressNoResponseArrow'
>

// Recharts `dot` is a function, not a component.
// eslint-disable-next-line react-refresh/only-export-components -- dot callback
export function audiogramSeriesDot(
  series: AudiogramChartSeries,
  overlappingEarPoints?: ReadonlySet<string>,
  suppressNoResponseArrow = false,
) {
  return (props: RechartsDotProps) =>
    renderAudiogramSeriesDot(series, props, overlappingEarPoints, suppressNoResponseArrow)
}

// eslint-disable-next-line react-refresh/only-export-components -- dot callback
export function renderAudiogramSeriesDot(
  series: Pick<
    AudiogramChartSeries,
    'key' | 'label' | 'earSide' | 'color' | 'muted' | 'hearingInstrumentCondition'
  >,
  props: RechartsDotProps,
  overlappingEarPoints?: ReadonlySet<string>,
  suppressNoResponseArrow = false,
) {
  return (
    <ChartDot
      {...props}
      stroke={props.stroke ?? series.color}
      seriesKey={series.key}
      seriesLabel={series.label}
      earSide={series.earSide}
      aided={isAidedHearingInstrumentCondition(series.hearingInstrumentCondition)}
      muted={series.muted}
      overlappingEarPoints={overlappingEarPoints}
      suppressNoResponseArrow={suppressNoResponseArrow}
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
  aided = false,
  muted = false,
  overlappingEarPoints,
  suppressNoResponseArrow = false,
}: ChartDotProps) {
  const registerTarget = useRegisterAudiogramHitTarget()
  const captureRef = React.useRef<SVGCircleElement>(null)
  const targetId = `${seriesKey}-${payload?.frequencyHz ?? 'na'}`
  const earOffset = thresholdPointOverlapOffsetPx(earSide, payload, overlappingEarPoints)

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
      ...(payload.maskingLevelDb != null ? { maskingLevelDb: payload.maskingLevelDb } : {}),
      containerX: elRect.left - containerRect.left + elRect.width / 2,
      containerY: elRect.top - containerRect.top + elRect.height / 2,
    }
    registerTarget(targetId, target)
    return () => registerTarget(targetId, null)
  }, [
    cx,
    cy,
    earOffset,
    earSide,
    payload?.frequencyHz,
    payload?.levelDb,
    payload?.masked,
    payload?.status,
    payload?.symbolKind,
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
      cx={cx + earOffset}
      cy={cy}
      color={color}
      kind={payload.symbolKind}
      earSide={earSide}
      aided={aided}
      noResponse={suppressNoResponseArrow ? false : payload.noResponse}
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

function seriesDisplayCategory(series: AudiogramChartSeries): AudiogramDisplayKeyId | null {
  if (series.isAdditionalMasking) return 'masking'
  if (series.earSide === 'binaural') return 'binaural'
  if (series.stimulusOutput === 'SF') return 'soundField'
  if (series.stimulusOutput === 'BC') return 'bcThresholds'
  if (series.stimulusOutput === 'AC') return 'acThresholds'
  return null
}

type AudiogramChartBodyProps = AudiogramChartProps & {
  series: AudiogramChartSeries[]
  /** Unfiltered series used to keep legend swatches clickable even when a category is toggled off. */
  legendAllSeries?: AudiogramChartSeries[]
  displayKey?: AudiogramDisplayKey
  onToggleCategory?: (id: AudiogramDisplayKeyId) => void
  comfortSeries?: AudiogramComfortSeries[]
  comfortStatusMarkers?: AudiogramComfortStatusMarker[]
  keyControls?: React.ReactNode
  tables?: React.ReactNode
}

function AudiogramChartBody({
  series,
  legendAllSeries,
  displayKey,
  onToggleCategory,
  comfortSeries = [],
  comfortStatusMarkers = [],
  keyControls = null,
  tables = null,
  layout = 'stacked',
  sideFooter = null,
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
  const overlappingEarPoints = React.useMemo(() => overlappingThresholdPointKeys(series), [series])
  const statusLayout = React.useMemo(
    () => buildAudiogramStatusMarkerLayout(series, comfortStatusMarkers),
    [series, comfortStatusMarkers],
  )
  const bottomPadding =
    statusLayout.maxRowsPerFrequency > 0
      ? 18 + 8 + statusLayout.maxRowsPerFrequency * AUDIOGRAM_STATUS_STRIP_ROW_HEIGHT_PX
      : 18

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

  const showPlot =
    series.length > 0 ||
    comfortSeries.length > 0 ||
    statusLayout.stripMarkers.length > 0 ||
    caption != null
  const hasSupplemental = keyControls != null || tables != null || sideFooter != null
  if (!showPlot && !hasSupplemental) {
    return <p className="text-muted-foreground text-sm">No threshold points to display.</p>
  }
  if (!showPlot) {
    return (
      <div className="space-y-3">
        {keyControls != null ? (
          <div
            data-audiogram-key-panel
            className="border-border/60 bg-muted/20 rounded-lg border px-3 py-2"
          >
            {keyControls}
          </div>
        ) : null}
        {tables}
        {sideFooter}
      </div>
    )
  }

  const tooltipStyle = audiogramHoverTooltipStyle(
    hoverHit,
    containerRef.current?.clientWidth ?? 400,
  )

  const seriesSummary = series.map((s) => s.label).join(', ')
  const ariaLabel =
    seriesSummary.length > 0 ? `Audiogram chart showing ${seriesSummary}` : 'Audiogram chart'
  const legendSource = legendAllSeries ?? series
  const legendSeries = legendSource.filter((s) => (s.legendLabel ?? s.label).trim().length > 0)
  const useSplitLayout = layout === 'split' && (keyControls != null || sideFooter != null)

  const seriesLegendRow =
    legendSeries.length > 0 ? (
      <div
        data-audiogram-legend
        className={cn(
          'flex min-h-5 text-[11px] leading-tight',
          useSplitLayout
            ? 'border-border/40 mt-2.5 flex-col items-start gap-1.5 border-t pt-2.5'
            : keyControls != null
              ? 'border-border/40 mt-2 flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2'
              : 'mb-1 flex-wrap items-center justify-center gap-x-3 gap-y-1',
        )}
      >
        {legendSeries.map((s) => {
          const distinctKinds: AudiogramSymbolKind[] = []
          for (const p of s.points) {
            if (p.symbolKind === 'status_marker' || p.levelDb == null) continue
            if (!distinctKinds.includes(p.symbolKind)) distinctKinds.push(p.symbolKind)
            if (distinctKinds.length === 2) break
          }
          const displayLabel = s.legendLabel ?? s.label
          const seriesAided = isAidedHearingInstrumentCondition(s.hearingInstrumentCondition)
          const swatchWidth = distinctKinds.length > 1 ? 32 : 18
          const category = seriesDisplayCategory(s)
          const isCategoryActive =
            category == null || displayKey == null ? true : displayKey[category]
          const interactive = category != null && onToggleCategory != null
          return (
            <span
              key={s.key}
              title={interactive ? `${s.label} â€” click to toggle` : s.label}
              tabIndex={interactive ? 0 : undefined}
              onClick={interactive ? () => onToggleCategory(category) : undefined}
              onKeyDown={
                interactive
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onToggleCategory(category)
                      }
                    }
                  : undefined
              }
              className={cn(
                'inline-flex items-center gap-1 whitespace-nowrap transition-opacity',
                s.muted ? 'text-muted-foreground' : 'font-medium',
                interactive && 'cursor-pointer hover:underline',
                !isCategoryActive && 'line-through opacity-45',
              )}
              style={s.muted ? undefined : { color: s.color }}
            >
              <svg
                aria-hidden
                width={swatchWidth}
                height={14}
                viewBox={`0 0 ${swatchWidth} 14`}
                className="shrink-0"
                opacity={s.muted ? 0.65 : 1}
              >
                <line
                  x1={1}
                  y1={7}
                  x2={swatchWidth - 1}
                  y2={7}
                  stroke={s.color}
                  strokeWidth={s.muted ? 1.25 : 1.5}
                  strokeDasharray={s.isAdditionalMasking ? '3 3' : undefined}
                />
                {distinctKinds.map((kind, idx) => {
                  const cx = distinctKinds.length > 1 ? (idx === 0 ? 9 : 23) : 9
                  return (
                    <g key={kind} transform={`translate(${cx} 7) scale(0.65) translate(${-cx} -7)`}>
                      <AudiogramSymbol
                        cx={cx}
                        cy={7}
                        color={s.color}
                        kind={kind}
                        aided={seriesAided}
                        offsetBc={false}
                      />
                    </g>
                  )
                })}
              </svg>
              <span>{displayLabel}</span>
            </span>
          )
        })}
      </div>
    ) : null

  const chartPanel = (
    <div
      ref={containerRef}
      data-audiogram-chart-root
      className="relative w-full min-w-0"
      role="img"
      aria-label={ariaLabel}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <p className="sr-only">Intensity (dB HL)</p>
      {caption != null ? <p className="text-muted-foreground mb-2 text-xs">{caption}</p> : null}
      {keyControls == null ? seriesLegendRow : null}
      <ChartContainer
        config={chartConfig}
        className={cn(
          layout === 'split'
            ? 'max-h-[560px] min-h-[340px] w-full'
            : 'max-h-[520px] min-h-[320px] w-full',
          className,
        )}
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
            padding={{ left: 18, right: 18 }}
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
            padding={{ top: 12, bottom: bottomPadding }}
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
          <AudiogramThresholdLinesLayer series={series} />
          {/* Recharts Line carries symbol dots only; AudiogramThresholdLinesLayer draws lines so they break across NoResponse/status points (HIMSA). */}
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
              strokeOpacity={0}
              strokeWidth={0}
              connectNulls={false}
              dot={audiogramSeriesDot(s, overlappingEarPoints, true)}
              activeDot={false}
              isAnimationActive={false}
            />
          ))}
          <AudiogramNoResponseArrowsLayer
            series={series}
            overlappingEarPoints={overlappingEarPoints}
          />
          <AudiogramStatusMarkerLayer layout={statusLayout} domain={frequencyAxis.domain} />
          <AudiogramComfortLayer series={comfortSeries} />
          <AudiogramSpeechDotsLayer
            speechDots={speechDots}
            speechThresholdCurve={speechThresholdCurve}
          />
        </LineChart>
      </ChartContainer>
      {useSplitLayout ? null : <AudiogramStatusSummary groups={statusLayout.summaryGroups} />}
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

  const keyPanel =
    keyControls != null || (useSplitLayout && sideFooter != null) ? (
      <div data-audiogram-key-panel className="border-border/60 bg-muted/20 rounded-lg border p-3">
        {keyControls}
        {useSplitLayout ? null : seriesLegendRow}
        {useSplitLayout && sideFooter != null ? (
          <div className={cn(keyControls != null && 'border-border/40 mt-3 border-t pt-3')}>
            {sideFooter}
          </div>
        ) : null}
      </div>
    ) : null

  return (
    <div className="space-y-3">
      {useSplitLayout ? (
        <div
          data-audiogram-split-layout
          className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]"
        >
          {chartPanel}
          <div className="space-y-3">
            {keyPanel}
            <AudiogramStatusSummary groups={statusLayout.summaryGroups} variant="panel" />
          </div>
        </div>
      ) : (
        <>
          {keyPanel}
          {chartPanel}
        </>
      )}
      {tables}
      {useSplitLayout ? null : sideFooter}
    </div>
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

function useAudiogramChartFilter(
  preset: AudiogramDisplayKey | undefined,
  viewGeneration: number | undefined,
) {
  const initial = React.useMemo(
    () => chartFilterFromDisplayKey(preset ?? ALL_ON_AUDIOGRAM_DISPLAY_KEY),
    [preset],
  )
  const [filter, setFilter] = React.useState<AudiogramChartFilter>(initial)
  React.useEffect(() => {
    setFilter(initial)
  }, [initial, viewGeneration])
  const toggle = React.useCallback((id: AudiogramChartFilterId) => {
    setFilter((current) => ({ ...current, [id]: !current[id] }))
  }, [])
  const selectEarView = React.useCallback((view: AudiogramEarView) => {
    setFilter((current) => ({
      ...current,
      rightEar: view === 'both' || view === 'right',
      leftEar: view === 'both' || view === 'left',
    }))
  }, [])
  return { filter, toggle, selectEarView }
}

function AudiogramKeyedChart({ audg, ...props }: AudiogramChartProps & { audg: AudgDataV1 }) {
  const { displayKey, toggle } = useAudiogramDisplayKey(
    props.displayKeyPreset,
    props.viewGeneration,
  )
  const {
    filter: chartFilter,
    toggle: toggleChartFilter,
    selectEarView,
  } = useAudiogramChartFilter(props.displayKeyPreset, props.viewGeneration)
  const present = React.useMemo(() => presentAudiogramEntries(audg), [audg])
  const chartFilterPresent = React.useMemo(() => presentAudiogramChartFilters(audg), [audg])
  const { buildThresholdSeries } = props
  const chartOnlyKey =
    (props.keyMode ?? (props.layout === 'split' ? 'chart' : 'legacy')) === 'chart'
  const allSeries = React.useMemo(
    () =>
      (buildThresholdSeries ?? toChartSeries)(
        thresholdEarsForDisplay(audg, ALL_ON_AUDIOGRAM_DISPLAY_KEY),
      ),
    [audg, buildThresholdSeries],
  )
  const filteredAudgForSplit = React.useMemo(
    () => (chartOnlyKey ? filterAudgForChart(audg, chartFilter) : audg),
    [audg, chartFilter, chartOnlyKey],
  )
  const effectiveComfortKey = React.useMemo(
    () => (chartOnlyKey ? comfortDisplayKeyFromChartFilter(chartFilter) : displayKey),
    [chartFilter, chartOnlyKey, displayKey],
  )
  const series = React.useMemo(
    () =>
      (buildThresholdSeries ?? toChartSeries)(
        chartOnlyKey ? filteredAudgForSplit : thresholdEarsForDisplay(audg, displayKey),
      ),
    [audg, buildThresholdSeries, chartOnlyKey, displayKey, filteredAudgForSplit],
  )
  const comfortSeries = React.useMemo(
    () => comfortSeriesFromAudg(filteredAudgForSplit, effectiveComfortKey),
    [effectiveComfortKey, filteredAudgForSplit],
  )
  const comfortStatusMarkers = React.useMemo(
    () => comfortStatusMarkersFromAudg(filteredAudgForSplit, effectiveComfortKey),
    [effectiveComfortKey, filteredAudgForSplit],
  )
  const supplemental = AUDIOGRAM_DISPLAY_KEY_IDS.some((id) => present[id])
  const showKeyControls = chartOnlyKey
    ? AUDIOGRAM_CHART_FILTER_IDS.some((id) => chartFilterPresent[id])
    : supplemental
  const tableDisplayKey = chartOnlyKey ? ALL_ON_AUDIOGRAM_DISPLAY_KEY : displayKey
  return (
    <AudiogramHitTargetsProvider>
      <AudiogramChartBody
        {...props}
        series={series}
        legendAllSeries={allSeries}
        displayKey={displayKey}
        onToggleCategory={toggle}
        comfortSeries={comfortSeries}
        comfortStatusMarkers={comfortStatusMarkers}
        keyControls={
          showKeyControls ? (
            chartOnlyKey ? (
              <AudiogramChartKeyPanel
                present={chartFilterPresent}
                filter={chartFilter}
                onToggle={toggleChartFilter}
                onSelectEarView={selectEarView}
                series={allSeries}
              />
            ) : (
              <AudiogramDisplayLegend
                present={present}
                displayKey={displayKey}
                onToggle={toggle}
                series={allSeries}
              />
            )
          ) : undefined
        }
        tables={
          supplemental ? (
            <>
              <AudiogramMaskingTable audg={audg} displayKey={tableDisplayKey} />
              <AudiogramSpeechTable audg={audg} displayKey={tableDisplayKey} />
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
