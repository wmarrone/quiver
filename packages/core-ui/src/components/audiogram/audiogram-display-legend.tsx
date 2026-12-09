'use client'

import { cn } from '@quiver/core-ui/lib/utils'

import {
  AUDIOGRAM_EAR_COLORS,
  AUDIOGRAM_SYMBOL_META,
  audiogramEarSortRank,
  type AudiogramChartPoint,
  type AudiogramChartSeries,
  type AudiogramSymbolKind,
} from './audg-data.js'
import {
  AUDIOGRAM_CHART_CURVE_FILTER_IDS,
  AUDIOGRAM_CHART_FILTER_LABELS,
  AUDIOGRAM_DISPLAY_KEY_IDS,
  AUDIOGRAM_DISPLAY_LEGEND_LABELS,
  type AudiogramChartFilter,
  type AudiogramChartFilterId,
  type AudiogramChartFilterPresence,
  type AudiogramDisplayKey,
  type AudiogramDisplayKeyId,
  type AudiogramDisplayPresence,
  type AudiogramEarView,
} from './audiogram-display-key.js'
import { AudiogramNoResponseArrow, AudiogramSymbol } from './audiogram-symbols.js'

export type AudiogramDisplayLegendProps = {
  present: AudiogramDisplayPresence
  displayKey: AudiogramDisplayKey
  onToggle: (id: AudiogramDisplayKeyId) => void
  /** All present threshold series (unfiltered by displayKey) so key swatches stay visible when toggled off. */
  series?: AudiogramChartSeries[]
  className?: string
}

type KeySwatch = {
  key: string
  kind: AudiogramSymbolKind
  color: string
  earRank: number
}

const PILL_BASE_CLASS =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors'
const PILL_ACTIVE_CLASS =
  'border-border bg-background text-foreground shadow-2xs hover:bg-muted/60 font-medium'
const PILL_INACTIVE_CLASS =
  'border-border/50 text-muted-foreground hover:bg-muted/40 bg-transparent opacity-60 line-through'

const SWATCH_STEP_PX = 12
const SWATCH_SCALE = 0.58

function displayCategoryForKind(kind: AudiogramSymbolKind): AudiogramDisplayKeyId | null {
  switch (AUDIOGRAM_SYMBOL_META[kind].category) {
    case 'binaural':
      return 'binaural'
    case 'sf':
      return 'soundField'
    case 'bc':
      return 'bcThresholds'
    case 'ac':
      return 'acThresholds'
    default:
      return null
  }
}

function chartFilterForPoint(
  kind: AudiogramSymbolKind,
  masked: boolean,
): AudiogramChartFilterId | null {
  switch (AUDIOGRAM_SYMBOL_META[kind].category) {
    case 'binaural':
      return masked ? 'binauralMasked' : 'binauralUnmasked'
    case 'sf':
      return masked ? 'sfMasked' : 'sfUnmasked'
    case 'bc':
      return masked ? 'bcMasked' : 'bcUnmasked'
    case 'ac':
      return masked ? 'acMasked' : 'acUnmasked'
    default:
      return null
  }
}

function collectKeySwatches(
  series: AudiogramChartSeries[] | undefined,
  matches: (point: AudiogramChartPoint) => boolean,
): KeySwatch[] {
  if (series == null || series.length === 0) return []
  const seen = new Set<string>()
  const result: KeySwatch[] = []
  for (const s of series) {
    const earRank = audiogramEarSortRank(s.earSide)
    for (const p of s.points) {
      if (p.symbolKind === 'status_marker' || p.levelDb == null) continue
      if (!matches(p)) continue
      const dedupeKey = `${p.symbolKind}:${s.color}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      result.push({ key: dedupeKey, kind: p.symbolKind, color: s.color, earRank })
    }
  }
  result.sort((a, b) => a.earRank - b.earRank)
  return result.slice(0, 4)
}

function collectSeriesLabels(
  series: AudiogramChartSeries[] | undefined,
  matches: (s: AudiogramChartSeries) => boolean,
): string | undefined {
  if (series == null || series.length === 0) return undefined
  const labels: string[] = []
  for (const s of series) {
    if (matches(s) && !labels.includes(s.label)) labels.push(s.label)
  }
  return labels.length > 0 ? labels.join(' · ') : undefined
}

function SwatchRowIcon({ swatches }: { swatches: KeySwatch[] }) {
  const width = swatches.length * SWATCH_STEP_PX + 2
  return (
    <svg aria-hidden width={width} height={14} viewBox={`0 0 ${width} 14`} className="shrink-0">
      {swatches.map((swatch, idx) => {
        const cx = 7 + idx * SWATCH_STEP_PX
        return (
          <g
            key={swatch.key}
            transform={`translate(${cx} 7) scale(${SWATCH_SCALE}) translate(${-cx} -7)`}
          >
            <AudiogramSymbol
              cx={cx}
              cy={7}
              color={swatch.color}
              kind={swatch.kind}
              offsetBc={false}
            />
          </g>
        )
      })}
    </svg>
  )
}

function OverlayKeyIcon({ id }: { id: 'masking' | 'noResponse' | 'toneMcl' | 'toneUcl' }) {
  switch (id) {
    case 'masking':
      return (
        <svg aria-hidden width={16} height={14} viewBox="0 0 16 14" className="shrink-0">
          <line
            x1={1}
            y1={7}
            x2={15}
            y2={7}
            stroke="currentColor"
            strokeWidth={1.6}
            strokeDasharray="3 2"
          />
        </svg>
      )
    case 'noResponse':
      return (
        <svg aria-hidden width={14} height={14} viewBox="0 0 14 14" className="shrink-0">
          <g transform="translate(11 3) scale(0.7) translate(-11 -3)">
            <AudiogramNoResponseArrow cx={11} cy={3} color="currentColor" earSide="right" />
          </g>
        </svg>
      )
    case 'toneMcl':
      return (
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="shrink-0">
          <path
            d="M 2.5 9.5 V 2.5 L 6 6.5 L 9.5 2.5 V 9.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'toneUcl':
      return (
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="shrink-0">
          <path
            d="M 3 2.5 V 6.5 C 3 8.5 4.2 9.5 6 9.5 C 7.8 9.5 9 8.5 9 6.5 V 2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        </svg>
      )
  }
}

const FALLBACK_SWATCHES: Partial<Record<AudiogramDisplayKeyId, KeySwatch[]>> = {
  acThresholds: [
    { key: 'ac-r', kind: 'ac_right_circle', color: AUDIOGRAM_EAR_COLORS.right, earRank: 0 },
    { key: 'ac-l', kind: 'ac_left_cross', color: AUDIOGRAM_EAR_COLORS.left, earRank: 1 },
  ],
  bcThresholds: [
    { key: 'bc-r', kind: 'bc_right_bracket', color: AUDIOGRAM_EAR_COLORS.right, earRank: 0 },
    { key: 'bc-l', kind: 'bc_left_bracket', color: AUDIOGRAM_EAR_COLORS.left, earRank: 1 },
  ],
  soundField: [{ key: 'sf', kind: 'sf', color: 'currentColor', earRank: 2 }],
  binaural: [{ key: 'bin', kind: 'binaural', color: 'currentColor', earRank: 2 }],
}

function KeyIcon({
  id,
  series,
}: {
  id: AudiogramDisplayKeyId
  series: AudiogramChartSeries[] | undefined
}) {
  const swatches = collectKeySwatches(series, (p) => displayCategoryForKind(p.symbolKind) === id)
  if (swatches.length > 0) return <SwatchRowIcon swatches={swatches} />

  const fallback = FALLBACK_SWATCHES[id]
  if (fallback != null) return <SwatchRowIcon swatches={fallback} />

  if (id === 'masking' || id === 'noResponse' || id === 'toneMcl' || id === 'toneUcl') {
    return <OverlayKeyIcon id={id} />
  }
  return null
}

function ChartFilterIcon({
  id,
  series,
}: {
  id: AudiogramChartFilterId
  series: AudiogramChartSeries[] | undefined
}) {
  const swatches = collectKeySwatches(
    series,
    (p) => chartFilterForPoint(p.symbolKind, p.masked) === id,
  )
  if (swatches.length > 0) return <SwatchRowIcon swatches={swatches} />

  if (id === 'noResponse' || id === 'toneMcl' || id === 'toneUcl') {
    return <OverlayKeyIcon id={id} />
  }
  return null
}

export type AudiogramChartKeyPanelProps = {
  present: AudiogramChartFilterPresence
  filter: AudiogramChartFilter
  onToggle: (id: AudiogramChartFilterId) => void
  onSelectEarView: (view: AudiogramEarView) => void
  series?: AudiogramChartSeries[]
}

const EAR_VIEW_OPTIONS: readonly { id: AudiogramEarView; label: string; dotColor?: string }[] = [
  { id: 'both', label: 'Both' },
  { id: 'right', label: 'Right', dotColor: AUDIOGRAM_EAR_COLORS.right },
  { id: 'left', label: 'Left', dotColor: AUDIOGRAM_EAR_COLORS.left },
]

function activeEarView(filter: AudiogramChartFilter): AudiogramEarView {
  if (filter.rightEar && !filter.leftEar) return 'right'
  if (filter.leftEar && !filter.rightEar) return 'left'
  return 'both'
}

export function AudiogramChartKeyPanel({
  present,
  filter,
  onToggle,
  onSelectEarView,
  series,
}: AudiogramChartKeyPanelProps) {
  const showEarToggle = present.rightEar && present.leftEar
  const curveIds = AUDIOGRAM_CHART_CURVE_FILTER_IDS.filter((id) => present[id])
  if (!showEarToggle && curveIds.length === 0) return null
  const earView = activeEarView(filter)

  return (
    <div role="group" aria-label="Audiogram display" className="space-y-2.5">
      {showEarToggle ? (
        <div className={cn(curveIds.length > 0 && 'border-border/40 border-b pb-2.5')}>
          <div
            role="group"
            aria-label="Ear selection"
            className="border-border bg-muted/40 inline-flex rounded-full border p-0.5"
          >
            {EAR_VIEW_OPTIONS.map((option) => {
              const active = earView === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs transition-colors',
                    active
                      ? 'bg-background text-foreground shadow-2xs font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => onSelectEarView(option.id)}
                >
                  {option.dotColor != null ? (
                    <svg aria-hidden width={8} height={8} viewBox="0 0 8 8" className="shrink-0">
                      <circle cx={4} cy={4} r={3} fill={option.dotColor} />
                    </svg>
                  ) : null}
                  <span>{option.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
      {curveIds.length > 0 ? (
        <div className="flex flex-col items-start gap-2">
          {curveIds.map((id) => {
            const active = filter[id]
            const title = collectSeriesLabels(series, (s) =>
              s.points.some(
                (p) =>
                  p.symbolKind !== 'status_marker' &&
                  p.levelDb != null &&
                  chartFilterForPoint(p.symbolKind, p.masked) === id,
              ),
            )
            return (
              <button
                key={id}
                type="button"
                title={title}
                aria-pressed={active}
                className={cn(PILL_BASE_CLASS, active ? PILL_ACTIVE_CLASS : PILL_INACTIVE_CLASS)}
                onClick={() => onToggle(id)}
              >
                <ChartFilterIcon id={id} series={series} />
                <span data-legend-label>{AUDIOGRAM_CHART_FILTER_LABELS[id]}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function AudiogramDisplayLegend({
  present,
  displayKey,
  onToggle,
  series,
  className,
}: AudiogramDisplayLegendProps) {
  const ids = AUDIOGRAM_DISPLAY_KEY_IDS.filter((id) => present[id])
  if (ids.length === 0) return null
  return (
    <div
      role="group"
      aria-label="Audiogram display"
      className={cn('flex flex-wrap items-center gap-1.5', className)}
    >
      {ids.map((id) => {
        const active = displayKey[id]
        const title = collectSeriesLabels(series, (s) =>
          id === 'masking'
            ? Boolean(s.isAdditionalMasking)
            : s.points.some(
                (p) =>
                  p.symbolKind !== 'status_marker' &&
                  p.levelDb != null &&
                  displayCategoryForKind(p.symbolKind) === id,
              ),
        )
        return (
          <button
            key={id}
            type="button"
            title={title}
            aria-pressed={active}
            className={cn(PILL_BASE_CLASS, active ? PILL_ACTIVE_CLASS : PILL_INACTIVE_CLASS)}
            onClick={() => onToggle(id)}
          >
            <KeyIcon id={id} series={series} />
            <span data-legend-label>{AUDIOGRAM_DISPLAY_LEGEND_LABELS[id]}</span>
          </button>
        )
      })}
    </div>
  )
}
