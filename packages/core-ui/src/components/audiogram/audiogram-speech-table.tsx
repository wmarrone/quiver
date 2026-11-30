'use client'

import {
  isAidedHearingInstrumentCondition,
  type AudgDataV1,
  type AudgWeberLateralization,
} from '@quiver/types'

import {
  AUDIOGRAM_DISPLAY_LEGEND_LABELS,
  type AudiogramDisplayKey,
} from './audiogram-display-key.js'
import { isDisplayableSpeechSection } from './audiogram-retained-measures.js'

type SpeechSection = NonNullable<AudgDataV1['speechReception']>[number]
type SpeechPoint = SpeechSection['points'][number]

const MISSING = '—'

type SpeechRowMeta = {
  label: string
  aidedRank: number
  conductionRank: number
  earRank: number
}

const WEBER_ROW_META: SpeechRowMeta = {
  label: 'Binaural',
  aidedRank: 0,
  conductionRank: 5,
  earRank: 2,
}

const WEBER_TEXT: Record<AudgWeberLateralization, string> = {
  left: 'Left',
  right: 'Right',
  midline: 'Midline',
  unknown: 'Unknown',
}

type ColumnId = 'srt' | 'speechDiscrimination' | 'speechMcl' | 'speechUcl' | 'weber'

const COLUMN_DEFS: {
  id: ColumnId
  label: string
  enabled: (key: AudiogramDisplayKey) => boolean
}[] = [
  { id: 'srt', label: AUDIOGRAM_DISPLAY_LEGEND_LABELS.srt, enabled: (key) => key.srt },
  {
    id: 'speechDiscrimination',
    label: AUDIOGRAM_DISPLAY_LEGEND_LABELS.speechDiscrimination,
    enabled: (key) => key.speechDiscrimination,
  },
  {
    id: 'speechMcl',
    label: AUDIOGRAM_DISPLAY_LEGEND_LABELS.speechMcl,
    enabled: (key) => key.speechMcl,
  },
  {
    id: 'speechUcl',
    label: AUDIOGRAM_DISPLAY_LEGEND_LABELS.speechUcl,
    enabled: (key) => key.speechUcl,
  },
  { id: 'weber', label: AUDIOGRAM_DISPLAY_LEGEND_LABELS.weber, enabled: (key) => key.weber },
]

function finiteInRange(value: number | undefined, min: number, max: number): number | null {
  if (value == null || !Number.isFinite(value)) return null
  if (value < min || value > max) return null
  return value
}

function conductionSuffixAndRank(
  stimulusOutput: SpeechSection['stimulusOutput'],
  transducer: SpeechSection['transducer'],
): { suffix: string; rank: number } {
  if (stimulusOutput === 'AC' && transducer === 'headphone') {
    return { suffix: ' AC, headphone', rank: 0 }
  }
  if (stimulusOutput === 'AC' && transducer === 'insert') {
    return { suffix: ' AC, insert', rank: 1 }
  }
  if (stimulusOutput === 'AC') return { suffix: ' AC', rank: 2 }
  if (stimulusOutput === 'BC') return { suffix: ' BC', rank: 3 }
  if (stimulusOutput === 'SF') return { suffix: ' SF', rank: 4 }
  return { suffix: '', rank: 5 }
}

function earNameAndRank(
  earSide: SpeechSection['earSide'],
  index: number,
): { name: string; rank: number } {
  if (earSide === 'right') return { name: 'Right', rank: 0 }
  if (earSide === 'left') return { name: 'Left', rank: 1 }
  if (earSide === 'binaural') return { name: 'Binaural', rank: 2 }
  return { name: `Ear ${index + 1}`, rank: 3 }
}

function rowMeta(section: SpeechSection, index: number): SpeechRowMeta {
  const ear = earNameAndRank(section.earSide, index)
  const conduction = conductionSuffixAndRank(section.stimulusOutput, section.transducer)
  const aided = isAidedHearingInstrumentCondition(section.hearingInstrumentCondition)
  return {
    label: `${ear.name}${conduction.suffix}${aided ? ' (aided)' : ''}`,
    aidedRank: aided ? 1 : 0,
    conductionRank: conduction.rank,
    earRank: ear.rank,
  }
}

function withStatus(body: string, status: string | undefined): string {
  if (status == null || status.length === 0) return body
  return `${body} ${status}`
}

function levelCell(points: SpeechPoint[]): string {
  if (points.length === 0) return MISSING
  return points
    .map((point) => {
      const level = finiteInRange(point.stimulusLevelDb, -20, 140)
      return withStatus(level == null ? MISSING : String(level), point.status)
    })
    .join(', ')
}

function discriminationCell(points: SpeechPoint[]): string {
  if (points.length === 0) return MISSING
  return points
    .map((point) => {
      const level = finiteInRange(point.stimulusLevelDb, -20, 140)
      const score = finiteInRange(point.scorePercent, 0, 100)
      let body = MISSING
      if (score != null && level != null) body = `${score} at ${level}`
      else if (score != null) body = String(score)
      else if (level != null) body = String(level)
      return withStatus(body, point.status)
    })
    .join(', ')
}

function pointsByRow(
  sections: SpeechSection[] | undefined,
  metaByLabel: Map<string, SpeechRowMeta>,
): Map<string, SpeechPoint[]> {
  const rows = new Map<string, SpeechPoint[]>()
  for (const [index, section] of (sections ?? []).entries()) {
    if (!isDisplayableSpeechSection(section)) continue
    const meta = rowMeta(section, index)
    if (!metaByLabel.has(meta.label)) metaByLabel.set(meta.label, meta)
    const existing = rows.get(meta.label) ?? []
    existing.push(...section.points)
    rows.set(meta.label, existing)
  }
  return rows
}

function weberText(audg: AudgDataV1): string | null {
  const points = audg.weber?.points ?? []
  if (points.length === 0) return null
  return points
    .map((point) => `${point.frequencyHz} ${WEBER_TEXT[point.lateralization]}`)
    .join(', ')
}

function orderedLabels(activeRows: Map<string, SpeechRowMeta>): string[] {
  return [...activeRows.values()]
    .sort(
      (a, b) =>
        a.aidedRank - b.aidedRank ||
        a.conductionRank - b.conductionRank ||
        a.earRank - b.earRank ||
        a.label.localeCompare(b.label),
    )
    .map((meta) => meta.label)
}

function cellFor(
  id: ColumnId,
  label: string,
  grouped: Record<ColumnId, Map<string, SpeechPoint[]>>,
  weber: string | null,
): string {
  if (id === 'weber') return label === 'Binaural' && weber != null ? weber : MISSING
  const points = grouped[id].get(label) ?? []
  if (id === 'speechDiscrimination') return discriminationCell(points)
  return levelCell(points)
}

function activeColumns(audg: AudgDataV1, key: AudiogramDisplayKey): ColumnId[] {
  const weber = weberText(audg)
  return COLUMN_DEFS.filter((column) => column.enabled(key)).flatMap((column) => {
    if (column.id === 'weber') return weber != null ? [column.id] : []
    const sections = sectionsFor(audg, column.id)
    return (sections ?? []).some(isDisplayableSpeechSection) ? [column.id] : []
  })
}

function sectionsFor(audg: AudgDataV1, id: ColumnId): SpeechSection[] | undefined {
  if (id === 'srt') return audg.speechReception
  if (id === 'speechDiscrimination') return audg.speechDiscrimination
  if (id === 'speechMcl') return audg.speechMostComfortableLevel
  if (id === 'speechUcl') return audg.speechUncomfortableLevel
  return undefined
}

function maskingLines(audg: AudgDataV1, key: AudiogramDisplayKey): string[] {
  if (!key.masking) return []
  return (audg.additionalMasking ?? []).map(
    (point) => `${point.frequencyHz} ${point.maskingLevelDb}`,
  )
}

type SpeechTableModel = {
  columns: { id: ColumnId; label: string }[]
  rows: { label: string; cells: string[] }[]
  masking: string[]
}

function buildSpeechTable(audg: AudgDataV1, key: AudiogramDisplayKey): SpeechTableModel | null {
  const columnIds = activeColumns(audg, key)
  const masking = maskingLines(audg, key)
  if (columnIds.length === 0 && masking.length === 0) return null
  const metaByLabel = new Map<string, SpeechRowMeta>()
  const grouped = {
    srt: pointsByRow(audg.speechReception, metaByLabel),
    speechDiscrimination: pointsByRow(audg.speechDiscrimination, metaByLabel),
    speechMcl: pointsByRow(audg.speechMostComfortableLevel, metaByLabel),
    speechUcl: pointsByRow(audg.speechUncomfortableLevel, metaByLabel),
    weber: new Map<string, SpeechPoint[]>(),
  }
  const weber = weberText(audg)
  const activeRows = new Map<string, SpeechRowMeta>()
  for (const id of columnIds) {
    if (id === 'weber') {
      activeRows.set(WEBER_ROW_META.label, WEBER_ROW_META)
      continue
    }
    for (const label of grouped[id].keys()) {
      activeRows.set(label, metaByLabel.get(label)!)
    }
  }
  const columns = COLUMN_DEFS.filter((column) => columnIds.includes(column.id)).map((column) => ({
    id: column.id,
    label: column.label,
  }))
  const rows = orderedLabels(activeRows).map((label) => ({
    label,
    cells: columns.map((column) => cellFor(column.id, label, grouped, weber)),
  }))
  return { columns, rows, masking }
}

export function AudiogramSpeechTable({
  audg,
  displayKey,
}: {
  audg: AudgDataV1
  displayKey: AudiogramDisplayKey
}) {
  const model = buildSpeechTable(audg, displayKey)
  if (model == null) return null
  return (
    <table aria-label="Speech results" className="mt-3 w-full text-xs">
      <thead>
        <tr>
          <th scope="col">Ear</th>
          {model.columns.map((column) => (
            <th key={column.id} scope="col">
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {model.rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            {row.cells.map((cell, index) => (
              <td key={`${row.label}-${index}`}>{cell}</td>
            ))}
          </tr>
        ))}
        {model.masking.map((line) => (
          <tr key={`mask-${line}`}>
            <th scope="row">Additional masking</th>
            <td colSpan={Math.max(model.columns.length, 1)}>{line}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
