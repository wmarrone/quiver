import {
  hearingLevelDb,
  type AudgDataV1,
  type AudgEarV1,
  type AudgTonePointV1,
} from '@quiver/types'

import { AUDIOGRAM_DB_HL_DOMAIN, seriesColor } from './audg-data.js'
import type { AudiogramDisplayKey } from './audiogram-display-key.js'

export type ComfortGlyph = 'M' | 'U'

export type AudiogramComfortPoint = {
  frequencyHz: number
  levelDb: number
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
  if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) return null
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
): AudiogramComfortSeries[] {
  if (sections == null) return []
  const grouped = new Map<string, AudiogramComfortSeries>()
  let unknownIndex = 0
  for (const section of sections) {
    const points: AudiogramComfortPoint[] = []
    for (const point of section.tonePoints) {
      const levelDb = plottableComfortDb(point)
      if (levelDb == null) continue
      points.push({ frequencyHz: point.frequencyHz, levelDb })
    }
    if (points.length === 0) continue
    const existing = grouped.get(section.earSide)
    if (existing != null) {
      existing.points.push(...points)
      continue
    }
    const colorIndex = section.earSide === 'unknown' ? unknownIndex++ : 0
    grouped.set(section.earSide, {
      key: `${glyph}-${section.earSide}`,
      glyph,
      color: comfortColor(section.earSide, colorIndex),
      earSide: section.earSide,
      points,
    })
  }
  for (const series of grouped.values()) {
    series.points.sort((a, b) => a.frequencyHz - b.frequencyHz)
  }
  return [...grouped.values()]
}

export function comfortSeriesFromAudg(
  audg: AudgDataV1,
  key: AudiogramDisplayKey,
): AudiogramComfortSeries[] {
  const mcl = key.toneMcl ? seriesForGlyph('M', audg.mostComfortableLevel) : []
  const ucl = key.toneUcl ? seriesForGlyph('U', audg.uncomfortableLevel) : []
  return [...mcl, ...ucl]
}
