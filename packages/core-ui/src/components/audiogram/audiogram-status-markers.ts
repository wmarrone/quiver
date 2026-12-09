import { isAidedHearingInstrumentCondition, type AudgEarV1 } from '@quiver/types'

import type { AudiogramChartSeries, AudiogramStatusMarkerLabel } from './audg-data.js'
import type { AudiogramComfortStatusMarker } from './audiogram-comfort-series.js'

export type AudiogramStripStatusMarker = {
  key: string
  frequencyHz: number
  earSide: AudgEarV1['earSide']
  color: string
  statusLabel: AudiogramStatusMarkerLabel
  rowIndex: number
}

export type AudiogramStatusSummaryEntry = {
  key: string
  earSide: AudgEarV1['earSide']
  earLabel: string
  color: string
  curves: string[]
  statusLabel: AudiogramStatusMarkerLabel
}

export type AudiogramStatusSummaryGroup = {
  frequencyHz: number
  entries: AudiogramStatusSummaryEntry[]
}

export type AudiogramStatusMarkerLayout = {
  stripMarkers: AudiogramStripStatusMarker[]
  maxRowsPerFrequency: number
  summaryGroups: AudiogramStatusSummaryGroup[]
}

type RawStatusItem = {
  frequencyHz: number
  earSide: AudgEarV1['earSide']
  color: string
  curveTag: string
  statusLabel: AudiogramStatusMarkerLabel
}

function earSortOrder(earSide: AudgEarV1['earSide']): number {
  if (earSide === 'right') return 0
  if (earSide === 'left') return 1
  if (earSide === 'binaural') return 2
  return 3
}

function earShortName(earSide: AudgEarV1['earSide']): string {
  if (earSide === 'right') return 'Right'
  if (earSide === 'left') return 'Left'
  if (earSide === 'binaural') return 'Binaural'
  return 'Other'
}

function thresholdCurveTag(series: AudiogramChartSeries): string {
  const aided = isAidedHearingInstrumentCondition(series.hearingInstrumentCondition)
    ? ' (aided)'
    : ''
  const suffix = series.isAdditionalMasking ? ' (masked)' : ''
  if (series.stimulusOutput === 'AC') return `AC${aided}${suffix}`
  if (series.stimulusOutput === 'BC') return `BC${aided}${suffix}`
  if (series.stimulusOutput === 'SF') return `SF${aided}${suffix}`
  return series.label.trim().length > 0 ? series.label : 'Tone'
}

/**
 * Collects status markers (NM/DNT/CNT/Unrecognized) from threshold and comfort curves,
 * stacking one row per (ear, status) at each frequency so ears never paint over each other,
 * and building a compact per-frequency attribution list for the footer strip.
 */
export function buildAudiogramStatusMarkerLayout(
  series: readonly AudiogramChartSeries[],
  comfortStatusMarkers: readonly AudiogramComfortStatusMarker[] = [],
): AudiogramStatusMarkerLayout {
  const raw: RawStatusItem[] = []
  for (const s of series) {
    const curveTag = thresholdCurveTag(s)
    const color = typeof s.color === 'string' ? s.color : '#000000'
    for (const point of s.points) {
      if (point.symbolKind !== 'status_marker') continue
      if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) continue
      raw.push({
        frequencyHz: point.frequencyHz,
        earSide: s.earSide,
        color,
        curveTag,
        statusLabel: point.statusLabel ?? 'Unrecognized',
      })
    }
  }
  for (const item of comfortStatusMarkers) {
    if (!Number.isFinite(item.frequencyHz) || item.frequencyHz <= 0) continue
    raw.push(item)
  }
  if (raw.length === 0) {
    return { stripMarkers: [], maxRowsPerFrequency: 0, summaryGroups: [] }
  }

  const byFreq = new Map<number, RawStatusItem[]>()
  for (const item of raw) {
    const list = byFreq.get(item.frequencyHz) ?? []
    list.push(item)
    byFreq.set(item.frequencyHz, list)
  }

  const frequencies = [...byFreq.keys()].sort((a, b) => a - b)
  const stripMarkers: AudiogramStripStatusMarker[] = []
  const summaryGroups: AudiogramStatusSummaryGroup[] = []
  let maxRowsPerFrequency = 0

  for (const frequencyHz of frequencies) {
    const items = byFreq.get(frequencyHz)!
    const grouped = new Map<string, AudiogramStatusSummaryEntry>()
    for (const item of items) {
      const entryKey = `${item.earSide}:${item.color}:${item.statusLabel}`
      const existing = grouped.get(entryKey)
      if (existing != null) {
        if (!existing.curves.includes(item.curveTag)) existing.curves.push(item.curveTag)
      } else {
        grouped.set(entryKey, {
          key: `${frequencyHz}-${entryKey}`,
          earSide: item.earSide,
          earLabel: earShortName(item.earSide),
          color: item.color,
          curves: [item.curveTag],
          statusLabel: item.statusLabel,
        })
      }
    }
    const entries = [...grouped.values()].sort(
      (a, b) =>
        earSortOrder(a.earSide) - earSortOrder(b.earSide) ||
        a.statusLabel.localeCompare(b.statusLabel),
    )
    maxRowsPerFrequency = Math.max(maxRowsPerFrequency, entries.length)
    for (const [rowIndex, entry] of entries.entries()) {
      stripMarkers.push({
        key: entry.key,
        frequencyHz,
        earSide: entry.earSide,
        color: entry.color,
        statusLabel: entry.statusLabel,
        rowIndex,
      })
    }
    summaryGroups.push({ frequencyHz, entries })
  }

  return { stripMarkers, maxRowsPerFrequency, summaryGroups }
}
