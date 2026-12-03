import {
  hearingLevelDb,
  isNoResponseStatus,
  isToneThreshold,
  type AudgDataV1,
  type AudgEarV1,
  type AudgTonePointV1,
} from '@quiver/types'

import { AUDIOGRAM_DB_HL_DOMAIN, seriesColor } from './audg-data.js'
import type { AudiogramDisplayKey } from './audiogram-display-key.js'

export type ComfortGlyph = 'M' | 'U'

export type AudiogramComfortPoint = {
  frequencyHz: number
  /** Null breaks the dashed comfort line across non-threshold statuses and unplottable levels. */
  levelDb: number | null
  noResponse: boolean
}

export type AudiogramComfortSeries = {
  key: string
  glyph: ComfortGlyph
  color: string
  earSide: AudgEarV1['earSide']
  points: AudiogramComfortPoint[]
}

function plottableComfortDb(point: AudgTonePointV1): number | null {
  const level = hearingLevelDb(point)
  if (level == null || !Number.isFinite(level)) return null
  if (level < AUDIOGRAM_DB_HL_DOMAIN[0] || level > AUDIOGRAM_DB_HL_DOMAIN[1]) return null
  return level
}

function comfortColor(earSide: AudgEarV1['earSide'], unknownIndex: number): string {
  if (earSide === 'binaural') return seriesColor(earSide, 2)
  return seriesColor(earSide, unknownIndex)
}

function seriesForGlyph(
  glyph: ComfortGlyph,
  sections: AudgEarV1[] | undefined,
  includeNoResponse: boolean,
): AudiogramComfortSeries[] {
  if (sections == null) return []
  const results: AudiogramComfortSeries[] = []
  let unknownIndex = 0
  for (const [index, section] of sections.entries()) {
    const points: AudiogramComfortPoint[] = []
    for (const point of section.tonePoints) {
      if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) continue
      if (!isToneThreshold(point.status)) {
        points.push({ frequencyHz: point.frequencyHz, levelDb: null, noResponse: false })
        continue
      }
      const noResponse = isNoResponseStatus(point.status)
      if (noResponse && !includeNoResponse) continue
      const levelDb = plottableComfortDb(point)
      if (levelDb == null) {
        points.push({ frequencyHz: point.frequencyHz, levelDb: null, noResponse: false })
        continue
      }
      points.push({ frequencyHz: point.frequencyHz, levelDb, noResponse })
    }
    if (!points.some((p) => p.levelDb != null)) continue
    points.sort((a, b) => a.frequencyHz - b.frequencyHz)
    const colorIndex = section.earSide === 'unknown' ? unknownIndex++ : 0
    results.push({
      key: `${glyph}-${section.earSide}-${index}`,
      glyph,
      color: comfortColor(section.earSide, colorIndex),
      earSide: section.earSide,
      points,
    })
  }
  return results
}

export function comfortSeriesFromAudg(
  audg: AudgDataV1,
  key: AudiogramDisplayKey,
): AudiogramComfortSeries[] {
  const mcl = key.toneMcl ? seriesForGlyph('M', audg.mostComfortableLevel, key.noResponse) : []
  const ucl = key.toneUcl ? seriesForGlyph('U', audg.uncomfortableLevel, key.noResponse) : []
  return [...mcl, ...ucl]
}
