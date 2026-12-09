import {
  hearingLevelDb,
  isNoResponseStatus,
  isToneThreshold,
  type AudgDataV1,
  type AudgEarV1,
  type AudgTonePointV1,
} from '@quiver/types'

import {
  AUDIOGRAM_DB_HL_DOMAIN,
  seriesColor,
  tonePointStatusMarkerLabel,
  type AudiogramStatusMarkerLabel,
} from './audg-data.js'
import type { AudiogramDisplayKey } from './audiogram-display-key.js'

export type ComfortGlyph = 'M' | 'U'

export type AudiogramComfortPoint = {
  frequencyHz: number
  /** Null breaks the dashed comfort line across non-threshold statuses and unplottable levels. */
  levelDb: number | null
  noResponse: boolean
  /** Present and true only on masked comfort thresholds when masking display is on. */
  masked?: boolean
}

export type AudiogramComfortSeries = {
  key: string
  glyph: ComfortGlyph
  color: string
  earSide: AudgEarV1['earSide']
  stimulusOutput?: AudgEarV1['stimulusOutput']
  transducer?: AudgEarV1['transducer']
  hearingInstrumentCondition?: AudgEarV1['hearingInstrumentCondition']
  points: AudiogramComfortPoint[]
}

export type AudiogramComfortStatusMarker = {
  frequencyHz: number
  earSide: AudgEarV1['earSide']
  color: string
  curveTag: 'MCL' | 'UCL'
  statusLabel: AudiogramStatusMarkerLabel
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
  includeMasking: boolean,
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
      const masked = includeMasking && point.masked
      points.push({
        frequencyHz: point.frequencyHz,
        levelDb,
        noResponse,
        ...(masked ? { masked: true } : {}),
      })
    }
    if (!points.some((p) => p.levelDb != null)) continue
    points.sort((a, b) => a.frequencyHz - b.frequencyHz)
    const colorIndex = section.earSide === 'unknown' ? unknownIndex++ : 0
    results.push({
      key: `${glyph}-${section.earSide}-${index}`,
      glyph,
      color: comfortColor(section.earSide, colorIndex),
      earSide: section.earSide,
      ...(section.stimulusOutput != null ? { stimulusOutput: section.stimulusOutput } : {}),
      ...(section.transducer != null ? { transducer: section.transducer } : {}),
      ...(section.hearingInstrumentCondition != null
        ? { hearingInstrumentCondition: section.hearingInstrumentCondition }
        : {}),
      points,
    })
  }
  return results
}

function statusMarkersForComfort(
  curveTag: 'MCL' | 'UCL',
  sections: AudgEarV1[] | undefined,
): AudiogramComfortStatusMarker[] {
  if (sections == null) return []
  const markers: AudiogramComfortStatusMarker[] = []
  let unknownIndex = 0
  for (const section of sections) {
    const colorIndex = section.earSide === 'unknown' ? unknownIndex++ : 0
    const color = comfortColor(section.earSide, colorIndex)
    for (const point of section.tonePoints) {
      if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) continue
      if (isToneThreshold(point.status)) continue
      markers.push({
        frequencyHz: point.frequencyHz,
        earSide: section.earSide,
        color,
        curveTag,
        statusLabel: tonePointStatusMarkerLabel(point.status) ?? 'Unrecognized',
      })
    }
  }
  return markers
}

export function comfortStatusMarkersFromAudg(
  audg: AudgDataV1,
  key: AudiogramDisplayKey,
): AudiogramComfortStatusMarker[] {
  if (!key.statusMarkers) return []
  const mcl = key.toneMcl ? statusMarkersForComfort('MCL', audg.mostComfortableLevel) : []
  const ucl = key.toneUcl ? statusMarkersForComfort('UCL', audg.uncomfortableLevel) : []
  return [...mcl, ...ucl]
}

export type ComfortTransducerCue = 'H' | 'I' | 'S' | 'B'

export function comfortTransducerCue(series: AudiogramComfortSeries): ComfortTransducerCue | null {
  if (series.transducer === 'insert') return 'I'
  if (series.transducer === 'sound_field' || series.stimulusOutput === 'SF') return 'S'
  if (series.transducer === 'bone' || series.stimulusOutput === 'BC') return 'B'
  if (series.transducer === 'headphone' || series.stimulusOutput === 'AC') return 'H'
  return null
}

export function comfortSeriesFromAudg(
  audg: AudgDataV1,
  key: AudiogramDisplayKey,
): AudiogramComfortSeries[] {
  const mcl = key.toneMcl
    ? seriesForGlyph('M', audg.mostComfortableLevel, key.noResponse, key.masking)
    : []
  const ucl = key.toneUcl
    ? seriesForGlyph('U', audg.uncomfortableLevel, key.noResponse, key.masking)
    : []
  return [...mcl, ...ucl]
}
