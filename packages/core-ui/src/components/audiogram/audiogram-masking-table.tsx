'use client'

import { isNoResponseStatus, isToneThreshold, type AudgDataV1, type AudgEarV1 } from '@quiver/types'

import { earDisplayLabel, formatAudiogramFrequencyTick } from './audg-data.js'
import { thresholdEarsForDisplay, type AudiogramDisplayKey } from './audiogram-display-key.js'

const MISSING = '—'

type MaskingRow = {
  key: string
  label: string
  levelsByFrequency: Map<number, string>
}

function finiteMaskingDb(value: number | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null
  if (value < -20 || value > 140) return null
  return value
}

function pointVisibleForComfort(
  point: AudgEarV1['tonePoints'][number],
  key: AudiogramDisplayKey,
): boolean {
  if (!isToneThreshold(point.status)) return key.statusMarkers
  if (isNoResponseStatus(point.status)) return key.noResponse
  return true
}

function appendMaskingLevel(map: Map<number, number[]>, frequencyHz: number, level: number): void {
  const list = map.get(frequencyHz) ?? []
  if (!list.includes(level)) list.push(level)
  map.set(frequencyHz, list)
}

function collectSectionMasking(
  sections: AudgEarV1[] | undefined,
  suffix: string | null,
  filterPoint: ((point: AudgEarV1['tonePoints'][number]) => boolean) | null,
  frequencies: Set<number>,
): MaskingRow[] {
  if (sections == null) return []
  const rows: MaskingRow[] = []
  let unknownIndex = 0
  for (const [index, section] of sections.entries()) {
    const byFreq = new Map<number, number[]>()
    for (const point of section.tonePoints) {
      if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) continue
      if (filterPoint != null && !filterPoint(point)) continue
      const primary = finiteMaskingDb(point.maskingLevelDb)
      const additional = finiteMaskingDb(point.additionalMaskingPoint?.maskingLevelDb)
      if (primary != null) {
        appendMaskingLevel(byFreq, point.frequencyHz, primary)
        frequencies.add(point.frequencyHz)
      }
      if (additional != null) {
        appendMaskingLevel(byFreq, point.frequencyHz, additional)
        frequencies.add(point.frequencyHz)
      }
    }
    if (byFreq.size === 0) continue
    const earIndex = section.earSide === 'unknown' ? unknownIndex++ : index
    const baseLabel = earDisplayLabel(
      section.earSide,
      earIndex,
      section.stimulusOutput,
      section.transducer,
      section.hearingInstrumentCondition,
      { includeBinauralConduction: true },
    )
    const levelsByFrequency = new Map<number, string>()
    for (const [freq, values] of byFreq) {
      levelsByFrequency.set(freq, values.join(' / '))
    }
    rows.push({
      key: `${suffix ?? 'thr'}-${section.earSide}-${section.stimulusOutput ?? 'na'}-${index}`,
      label: suffix != null ? `${baseLabel} ${suffix}` : baseLabel,
      levelsByFrequency,
    })
  }
  return rows
}

export type AudiogramMaskingTableProps = {
  audg: AudgDataV1
  displayKey: AudiogramDisplayKey
}

export function AudiogramMaskingTable({ audg, displayKey }: AudiogramMaskingTableProps) {
  if (!displayKey.masking) return null
  const frequencies = new Set<number>()
  const visibleThresholds = thresholdEarsForDisplay(audg, displayKey)
  const thresholdRows = collectSectionMasking(visibleThresholds.ears, null, null, frequencies)
  const mclRows = displayKey.toneMcl
    ? collectSectionMasking(
        audg.mostComfortableLevel,
        'MCL',
        (point) => pointVisibleForComfort(point, displayKey),
        frequencies,
      )
    : []
  const uclRows = displayKey.toneUcl
    ? collectSectionMasking(
        audg.uncomfortableLevel,
        'UCL',
        (point) => pointVisibleForComfort(point, displayKey),
        frequencies,
      )
    : []
  const rows = [...thresholdRows, ...mclRows, ...uclRows]
  if (rows.length === 0 || frequencies.size === 0) return null

  const sortedFrequencies = [...frequencies].sort((a, b) => a - b)

  return (
    <div data-audiogram-masking-table className="mt-3 overflow-x-auto">
      <table aria-label="Tone masking levels" className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-border border-b">
            <th scope="col" className="py-1 pr-3 font-medium">
              Masking (dB HL)
            </th>
            {sortedFrequencies.map((freq) => (
              <th key={freq} scope="col" className="px-2 py-1 text-center font-medium">
                {formatAudiogramFrequencyTick(freq)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-border/50 border-b last:border-b-0">
              <th scope="row" className="whitespace-nowrap py-1 pr-3 font-medium">
                {row.label}
              </th>
              {sortedFrequencies.map((freq) => (
                <td key={freq} className="text-muted-foreground px-2 py-1 text-center">
                  {row.levelsByFrequency.get(freq) ?? MISSING}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
