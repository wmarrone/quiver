'use client'

import { cn } from '@quiver/core-ui/lib/utils'

import {
  AUDIOGRAM_EAR_COLORS,
  isBinauralSymbolKind,
  isSfSymbolKind,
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
}

function categoryForKind(kind: AudiogramSymbolKind): AudiogramDisplayKeyId | null {
  if (isBinauralSymbolKind(kind)) return 'binaural'
  if (isSfSymbolKind(kind)) return 'soundField'
  if (kind.startsWith('bc_')) return 'bcThresholds'
  if (kind.startsWith('ac_')) return 'acThresholds'
  return null
}

function swatchesForCategory(
  id: AudiogramDisplayKeyId,
  series: AudiogramChartSeries[] | undefined,
): KeySwatch[] {
  if (series == null || series.length === 0) return []
  const seen = new Set<string>()
  const result: KeySwatch[] = []
  for (const s of series) {
    for (const p of s.points) {
      if (p.symbolKind === 'status_marker' || p.levelDb == null) continue
      if (categoryForKind(p.symbolKind) !== id) continue
      const dedupeKey = `${p.symbolKind}:${s.color}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      result.push({ key: dedupeKey, kind: p.symbolKind, color: s.color })
      if (result.length === 4) return result
    }
  }
  return result
}

function seriesLabelsForCategory(
  id: AudiogramDisplayKeyId,
  series: AudiogramChartSeries[] | undefined,
): string | undefined {
  if (series == null || series.length === 0) return undefined
  const labels: string[] = []
  for (const s of series) {
    const matches =
      id === 'masking'
        ? Boolean(s.isAdditionalMasking)
        : s.points.some(
            (p) =>
              p.symbolKind !== 'status_marker' &&
              p.levelDb != null &&
              categoryForKind(p.symbolKind) === id,
          )
    if (matches && !labels.includes(s.label)) labels.push(s.label)
  }
  return labels.length > 0 ? labels.join(' · ') : undefined
}

/**
 * Pure vector glyph (no SVG `<text>`) so button `textContent` remains the exact fixed legend label.
 */
function KeyGlyph({ kind, color, cx }: { kind: AudiogramSymbolKind; color: string; cx: number }) {
  const r = 3.5
  const cy = 6
  const maskedBox = (
    <rect
      x={cx - 4}
      y={cy - 4.5}
      width={8}
      height={9}
      fill="none"
      stroke={color}
      strokeWidth={1.1}
    />
  )
  switch (kind) {
    case 'ac_right_circle':
      return <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={1.6} />
    case 'ac_left_cross':
      return (
        <g stroke={color} strokeWidth={1.6} strokeLinecap="round">
          <line x1={cx - r} y1={cy - r} x2={cx + r} y2={cy + r} />
          <line x1={cx + r} y1={cy - r} x2={cx - r} y2={cy + r} />
        </g>
      )
    case 'ac_right_triangle':
      return (
        <polygon
          points={`${cx},${cy - r} ${cx - r},${cy + r} ${cx + r},${cy + r}`}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      )
    case 'ac_left_square':
      return (
        <rect
          x={cx - r}
          y={cy - r}
          width={r * 2}
          height={r * 2}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
        />
      )
    case 'bc_right_bracket':
      return (
        <path
          d={`M ${cx + 2} ${cy - 3.5} L ${cx - 2} ${cy} L ${cx + 2} ${cy + 3.5}`}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'bc_left_bracket':
      return (
        <path
          d={`M ${cx - 2} ${cy - 3.5} L ${cx + 2} ${cy} L ${cx - 2} ${cy + 3.5}`}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'bc_right_bracket_masked':
      return (
        <path
          d={`M ${cx + 2} ${cy - 3.5} H ${cx - 1.5} V ${cy + 3.5} H ${cx + 2}`}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'bc_left_bracket_masked':
      return (
        <path
          d={`M ${cx - 2} ${cy - 3.5} H ${cx + 1.5} V ${cy + 3.5} H ${cx - 2}`}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'sf':
    case 'sf_masked':
    case 'binaural_sf':
    case 'binaural_sf_masked':
      return (
        <g>
          {kind === 'sf_masked' || kind === 'binaural_sf_masked' ? maskedBox : null}
          <path
            d={`M ${cx + 2} ${cy - 2.5} C ${cx + 2} ${cy - 3.6} ${cx - 2} ${cy - 3.6} ${cx - 2} ${cy - 1.5} C ${cx - 2} ${cy} ${cx + 2} ${cy} ${cx + 2} ${cy + 1.6} C ${cx + 2} ${cy + 3.6} ${cx - 2} ${cy + 3.6} ${cx - 2} ${cy + 2.5}`}
            fill="none"
            stroke={color}
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        </g>
      )
    case 'sf_aided':
    case 'sf_aided_masked':
    case 'binaural_sf_aided':
    case 'binaural_sf_aided_masked':
      return (
        <g>
          {kind === 'sf_aided_masked' || kind === 'binaural_sf_aided_masked' ? maskedBox : null}
          <path
            d={`M ${cx - 2.5} ${cy + 3.2} L ${cx} ${cy - 3.2} L ${cx + 2.5} ${cy + 3.2} M ${cx - 1.5} ${cy + 1} H ${cx + 1.5}`}
            fill="none"
            stroke={color}
            strokeWidth={1.35}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )
    case 'binaural_bc':
    case 'binaural_bc_masked':
      return (
        <g>
          {kind === 'binaural_bc_masked' ? maskedBox : null}
          <path
            d={`M ${cx - 2} ${cy - 3.2} V ${cy + 3.2} H ${cx + 0.8} C ${cx + 2.3} ${cy + 3.2} ${cx + 2.3} ${cy} ${cx + 0.6} ${cy} H ${cx - 2} M ${cx - 2} ${cy - 3.2} H ${cx + 0.5} C ${cx + 2} ${cy - 3.2} ${cx + 2} ${cy} ${cx + 0.5} ${cy}`}
            fill="none"
            stroke={color}
            strokeWidth={1.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )
    default:
      return (
        <g>
          {kind === 'binaural_masked' ? maskedBox : null}
          <polygon
            points={`${cx},${cy - 3.5} ${cx + 3.5},${cy} ${cx},${cy + 3.5} ${cx - 3.5},${cy}`}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
          />
        </g>
      )
  }
}

function KeyIcon({
  id,
  series,
}: {
  id: AudiogramDisplayKeyId
  series: AudiogramChartSeries[] | undefined
}) {
  const swatches = swatchesForCategory(id, series)
  if (swatches.length > 0) {
    const step = 11
    const width = swatches.length * step + 2
    return (
      <svg aria-hidden width={width} height={12} viewBox={`0 0 ${width} 12`} className="shrink-0">
        {swatches.map((swatch, idx) => (
          <KeyGlyph
            key={swatch.key}
            kind={swatch.kind}
            color={swatch.color}
            cx={6.5 + idx * step}
          />
        ))}
      </svg>
    )
  }

  switch (id) {
    case 'acThresholds':
      return (
        <svg aria-hidden width={24} height={12} viewBox="0 0 24 12" className="shrink-0">
          <KeyGlyph kind="ac_right_circle" color={AUDIOGRAM_EAR_COLORS.right} cx={6.5} />
          <KeyGlyph kind="ac_left_cross" color={AUDIOGRAM_EAR_COLORS.left} cx={17.5} />
        </svg>
      )
    case 'bcThresholds':
      return (
        <svg aria-hidden width={22} height={12} viewBox="0 0 22 12" className="shrink-0">
          <KeyGlyph kind="bc_right_bracket" color={AUDIOGRAM_EAR_COLORS.right} cx={6} />
          <KeyGlyph kind="bc_left_bracket" color={AUDIOGRAM_EAR_COLORS.left} cx={16} />
        </svg>
      )
    case 'soundField':
      return (
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="shrink-0">
          <KeyGlyph kind="sf" color="currentColor" cx={6} />
        </svg>
      )
    case 'binaural':
      return (
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="shrink-0">
          <KeyGlyph kind="binaural" color="currentColor" cx={6} />
        </svg>
      )
    case 'masking':
      return (
        <svg aria-hidden width={16} height={12} viewBox="0 0 16 12" className="shrink-0">
          <line
            x1={1}
            y1={6}
            x2={15}
            y2={6}
            stroke="currentColor"
            strokeWidth={1.6}
            strokeDasharray="3 2"
          />
        </svg>
      )
    case 'noResponse':
      return (
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="shrink-0">
          <line
            x1={9}
            y1={3}
            x2={3}
            y2={9}
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          <path
            d="M 3 5.5 V 9 H 6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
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
    default:
      return null
  }
}

const PILL_BASE_CLASS =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors'
const PILL_ACTIVE_CLASS =
  'border-border bg-background text-foreground shadow-2xs hover:bg-muted/60 font-medium'
const PILL_INACTIVE_CLASS =
  'border-border/50 text-muted-foreground hover:bg-muted/40 bg-transparent opacity-60 line-through'

function filterIdForPoint(
  kind: AudiogramSymbolKind,
  masked: boolean,
): AudiogramChartFilterId | null {
  if (isBinauralSymbolKind(kind)) return masked ? 'binauralMasked' : 'binauralUnmasked'
  if (isSfSymbolKind(kind)) return masked ? 'sfMasked' : 'sfUnmasked'
  if (kind.startsWith('bc_')) return masked ? 'bcMasked' : 'bcUnmasked'
  if (kind.startsWith('ac_')) return masked ? 'acMasked' : 'acUnmasked'
  return null
}

function swatchesForChartFilter(
  id: AudiogramChartFilterId,
  series: AudiogramChartSeries[] | undefined,
): KeySwatch[] {
  if (series == null || series.length === 0) return []
  const seen = new Set<string>()
  const result: KeySwatch[] = []
  for (const s of series) {
    for (const p of s.points) {
      if (p.symbolKind === 'status_marker' || p.levelDb == null) continue
      if (filterIdForPoint(p.symbolKind, p.masked) !== id) continue
      const dedupeKey = `${p.symbolKind}:${s.color}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      result.push({ key: dedupeKey, kind: p.symbolKind, color: s.color })
      if (result.length === 4) return result
    }
  }
  return result
}

function seriesLabelsForChartFilter(
  id: AudiogramChartFilterId,
  series: AudiogramChartSeries[] | undefined,
): string | undefined {
  if (series == null || series.length === 0) return undefined
  const labels: string[] = []
  for (const s of series) {
    const matches = s.points.some(
      (p) =>
        p.symbolKind !== 'status_marker' &&
        p.levelDb != null &&
        filterIdForPoint(p.symbolKind, p.masked) === id,
    )
    if (matches && !labels.includes(s.label)) labels.push(s.label)
  }
  return labels.length > 0 ? labels.join(' · ') : undefined
}

function ChartFilterIcon({
  id,
  series,
}: {
  id: AudiogramChartFilterId
  series: AudiogramChartSeries[] | undefined
}) {
  const swatches = swatchesForChartFilter(id, series)
  if (swatches.length > 0) {
    const step = 11
    const width = swatches.length * step + 2
    return (
      <svg aria-hidden width={width} height={12} viewBox={`0 0 ${width} 12`} className="shrink-0">
        {swatches.map((swatch, idx) => (
          <KeyGlyph
            key={swatch.key}
            kind={swatch.kind}
            color={swatch.color}
            cx={6.5 + idx * step}
          />
        ))}
      </svg>
    )
  }
  if (id === 'noResponse' || id === 'toneMcl' || id === 'toneUcl') {
    return <KeyIcon id={id} series={undefined} />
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
            return (
              <button
                key={id}
                type="button"
                title={seriesLabelsForChartFilter(id, series)}
                aria-pressed={active}
                className={cn(PILL_BASE_CLASS, active ? PILL_ACTIVE_CLASS : PILL_INACTIVE_CLASS)}
                onClick={() => onToggle(id)}
              >
                <ChartFilterIcon id={id} series={series} />
                <span>{AUDIOGRAM_CHART_FILTER_LABELS[id]}</span>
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
        const title = seriesLabelsForCategory(id, series)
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
            <span>{AUDIOGRAM_DISPLAY_LEGEND_LABELS[id]}</span>
          </button>
        )
      })}
    </div>
  )
}
