import {
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_FREQUENCY_DOMAIN,
  AUDIOGRAM_SYMBOL_META,
  isSfSymbolKind,
  type AudiogramChartPoint,
  type AudiogramChartSeries,
  type AudiogramSymbolKind,
} from './audg-data.js'

/** LineChart margin — keep in sync with audiogram-chart.tsx */
export const AUDIOGRAM_CHART_MARGIN = { top: 28, right: 20, bottom: 24, left: 48 } as const

export const AUDIOGRAM_FREQ_AXIS_ID = 'audiogram-frequency'
export const AUDIOGRAM_DB_AXIS_ID = 'audiogram-intensity'
export const AUDIOGRAM_STATUS_STRIP_ROW_HEIGHT_PX = 12

/**
 * Uniform inner clearance from the frequency gridline (±2px -> 4px center-to-center gap)
 * across every split left/right symbol type:
 * - BC chevrons/brackets (half-width 3px): ±5px
 * - Unmasked letter glyphs S/A/M/U (half-width ~4px): ±6px
 * - AC glyphs O/X/△/□ and masked boxed S/A/M/U (half-width 7px): ±9px
 */
export const AUDIOGRAM_BC_HORIZONTAL_OFFSET_PX = 5
export const AUDIOGRAM_EAR_OVERLAP_OFFSET_PX = 6
export const AUDIOGRAM_WIDE_EAR_OVERLAP_OFFSET_PX = 9

export function audiogramOverlapHalfOffsetPx(kind: AudiogramSymbolKind): number {
  return AUDIOGRAM_SYMBOL_META[kind].wideGlyph
    ? AUDIOGRAM_WIDE_EAR_OVERLAP_OFFSET_PX
    : AUDIOGRAM_EAR_OVERLAP_OFFSET_PX
}

/** Signed horizontal offset for a coincident Right (-offset) or Left (+offset) mark. */
export function audiogramEarOverlapOffsetPx(
  earSide: AudiogramChartSeries['earSide'],
  wideGlyph: boolean,
  isOverlapping: boolean,
): number {
  if (!isOverlapping) return 0
  const offset = wideGlyph ? AUDIOGRAM_WIDE_EAR_OVERLAP_OFFSET_PX : AUDIOGRAM_EAR_OVERLAP_OFFSET_PX
  if (earSide === 'right') return -offset
  if (earSide === 'left') return offset
  return 0
}

/** Returns keys that appear on both Left and Right ears. */
export function findCoincidentLeftRightKeys(
  entries: Iterable<{ earSide: string; keys: Iterable<string> }>,
): Set<string> {
  const leftKeys = new Set<string>()
  const rightKeys = new Set<string>()
  for (const entry of entries) {
    if (entry.earSide !== 'left' && entry.earSide !== 'right') continue
    const target = entry.earSide === 'left' ? leftKeys : rightKeys
    for (const key of entry.keys) target.add(key)
  }
  const overlapping = new Set<string>()
  for (const key of leftKeys) {
    if (rightKeys.has(key)) overlapping.add(key)
  }
  return overlapping
}

/** Only AC and SF participate in collision-only L/R splitting (BC always offsets; binaural has no L/R pair). */
export function earOverlapGroup(kind: AudiogramSymbolKind): 'sf' | 'ac' | null {
  const category = AUDIOGRAM_SYMBOL_META[kind].category
  if (category === 'sf' || category === 'ac') return category
  return null
}

export function earOverlapKey(group: 'sf' | 'ac', frequencyHz: number, levelDb: number): string {
  return `${group}:${frequencyHz}:${levelDb}`
}

export function overlappingThresholdPointKeys(series: AudiogramChartSeries[]): Set<string> {
  return findCoincidentLeftRightKeys(
    series.map((item) => ({
      earSide: item.earSide,
      keys: item.points.flatMap((point) => {
        if (point.levelDb == null) return []
        const group = earOverlapGroup(point.symbolKind)
        return group == null ? [] : [earOverlapKey(group, point.frequencyHz, point.levelDb)]
      }),
    })),
  )
}

export function thresholdPointOverlapOffsetPx(
  earSide: AudiogramChartSeries['earSide'],
  point: AudiogramChartPoint | undefined,
  overlappingEarPoints?: ReadonlySet<string>,
): number {
  if (point == null || point.levelDb == null) return 0
  const group = earOverlapGroup(point.symbolKind)
  if (group == null) return 0
  const isOverlapping =
    overlappingEarPoints?.has(earOverlapKey(group, point.frequencyHz, point.levelDb)) === true
  return audiogramEarOverlapOffsetPx(
    earSide,
    AUDIOGRAM_SYMBOL_META[point.symbolKind].wideGlyph,
    isOverlapping,
  )
}

export function audiogramSymbolAnchorX(
  cx: number,
  kind: AudiogramSymbolKind,
  offsetBc = true,
): number {
  const bcOffset = offsetBc ? AUDIOGRAM_BC_HORIZONTAL_OFFSET_PX : 0
  if (kind.startsWith('bc_right')) return cx - bcOffset
  if (kind.startsWith('bc_left')) return cx + bcOffset
  return cx
}

export function audiogramNoResponseArrowEar(
  kind: AudiogramSymbolKind,
  earSide?: 'left' | 'right' | 'binaural' | 'unknown',
): 'left' | 'right' {
  if (
    kind.startsWith('bc_left') ||
    kind.startsWith('ac_left') ||
    kind === 'unknown_cross' ||
    kind === 'unknown_square' ||
    (isSfSymbolKind(kind) && earSide === 'left')
  ) {
    return 'left'
  }
  return 'right'
}

const LOG_FREQ_MIN = Math.log10(AUDIOGRAM_FREQUENCY_DOMAIN[0])
const LOG_FREQ_MAX = Math.log10(AUDIOGRAM_FREQUENCY_DOMAIN[1])
const DB_RANGE = AUDIOGRAM_DB_HL_DOMAIN[1] - AUDIOGRAM_DB_HL_DOMAIN[0]

export type PlottedPointHit = {
  seriesKey: string
  seriesLabel: string
  frequencyHz: number
  levelDb: number
  status: string
  masked: boolean
  maskingLevelDb?: number
  earSide: AudiogramChartSeries['earSide']
  statusLabel?: string
}

export function frequencyToPlotX(
  frequencyHz: number,
  plotWidth: number,
  marginLeft: number,
): number {
  const logF = Math.log10(Math.max(frequencyHz, AUDIOGRAM_FREQUENCY_DOMAIN[0]))
  const ratio = (logF - LOG_FREQ_MIN) / (LOG_FREQ_MAX - LOG_FREQ_MIN)
  return marginLeft + ratio * plotWidth
}

/** Screen position for the nearest-point tooltip. Null when nothing is hovered. */
export function audiogramHoverTooltipStyle(
  hoverHit: { containerX: number; containerY: number } | null,
  containerWidth: number,
): { left: number; top: number } | null {
  if (hoverHit == null) return null
  return {
    left: Math.min(hoverHit.containerX + 12, containerWidth - 200),
    top: Math.max(hoverHit.containerY - 8, 4),
  }
}

export function levelToPlotY(levelDb: number, plotHeight: number, marginTop: number): number {
  const ratio = (levelDb - AUDIOGRAM_DB_HL_DOMAIN[0]) / DB_RANGE
  return marginTop + ratio * plotHeight
}

export function plotPointToScreen(
  frequencyHz: number,
  levelDb: number,
  plotWidth: number,
  plotHeight: number,
  margin: typeof AUDIOGRAM_CHART_MARGIN,
): { x: number; y: number } {
  return {
    x: frequencyToPlotX(frequencyHz, plotWidth, margin.left),
    y: levelToPlotY(levelDb, plotHeight, margin.top),
  }
}

const MAX_FREQ_LOG_DISTANCE = 0.5 / Math.LN2 // half octave in log2 space
const MAX_DB_DISTANCE = 8

export function findNearestPlottedPoint(
  series: AudiogramChartSeries[],
  pointerX: number,
  pointerY: number,
  plotWidth: number,
  plotHeight: number,
  margin: typeof AUDIOGRAM_CHART_MARGIN = AUDIOGRAM_CHART_MARGIN,
): (PlottedPointHit & { screenX: number; screenY: number }) | null {
  if (plotWidth <= 0 || plotHeight <= 0) return null

  let best: (PlottedPointHit & { screenX: number; screenY: number; score: number }) | null = null

  for (const s of series) {
    for (const p of s.points) {
      // A status marker is not a hover candidate, even when a level is present.
      if (p.symbolKind === 'status_marker' || p.levelDb == null) continue
      const { x, y } = plotPointToScreen(p.frequencyHz, p.levelDb, plotWidth, plotHeight, margin)
      const dx = pointerX - x
      const dy = pointerY - y
      const pixelDist = Math.hypot(dx, dy)
      const pointerFreq = frequencyFromPlotX(pointerX, plotWidth, margin.left)
      const pointerDb = levelFromPlotY(pointerY, plotHeight, margin.top)
      const log2Dist = Math.abs(Math.log2(p.frequencyHz) - Math.log2(pointerFreq))
      const dbDist = Math.abs(p.levelDb - pointerDb)

      if (log2Dist > MAX_FREQ_LOG_DISTANCE || dbDist > MAX_DB_DISTANCE) continue
      if (pixelDist > 32) continue

      const score = pixelDist + log2Dist * 24 + dbDist * 0.75
      if (best == null || score < best.score) {
        best = {
          seriesKey: s.key,
          seriesLabel: s.label,
          frequencyHz: p.frequencyHz,
          levelDb: p.levelDb,
          status: p.status,
          masked: p.masked,
          ...(p.maskingLevelDb != null ? { maskingLevelDb: p.maskingLevelDb } : {}),
          earSide: s.earSide,
          screenX: x,
          screenY: y,
          score,
        }
      }
    }
  }

  if (best == null) return null
  const { score: _score, ...hit } = best
  return hit
}

function levelFromPlotY(plotY: number, plotHeight: number, marginTop: number): number {
  const ratio = (plotY - marginTop) / plotHeight
  return AUDIOGRAM_DB_HL_DOMAIN[0] + ratio * DB_RANGE
}

function frequencyFromPlotX(plotX: number, plotWidth: number, marginLeft: number): number {
  const ratio = (plotX - marginLeft) / plotWidth
  const logF = LOG_FREQ_MIN + ratio * (LOG_FREQ_MAX - LOG_FREQ_MIN)
  return 10 ** logF
}
