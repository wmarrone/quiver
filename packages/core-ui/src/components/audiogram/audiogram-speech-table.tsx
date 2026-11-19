'use client'

import type { AudgDataV1, AudgWeberLateralization } from '@quiver/types'

import { earDisplayLabel } from './audg-data.js'
import {
  AUDIOGRAM_DISPLAY_LEGEND_LABELS,
  type AudiogramDisplayKey,
} from './audiogram-display-key.js'

type SpeechSection = NonNullable<AudgDataV1['speechReception']>[number]
type SpeechPoint = SpeechSection['points'][number]

const MISSING = '—'
const ROW_ORDER = ['Right', 'Left', 'Binaural', 'SF']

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

function rowLabel(section: SpeechSection, index: number): string {
  if (section.stimulusOutput === 'SF') return 'SF'
  if (section.earSide === 'right') return 'Right'
  if (section.earSide === 'left') return 'Left'
  if (section.earSide === 'binaural') return 'Binaural'
  return earDisplayLabel(section.earSide, index, section.stimulusOutput, section.transducer)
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

function pointsByRow(sections: SpeechSection[] | undefined): Map<string, SpeechPoint[]> {
  const rows = new Map<string, SpeechPoint[]>()
  for (const [index, section] of (sections ?? []).entries()) {
    if (section.points.length === 0) continue
    const label = rowLabel(section, index)
    const existing = rows.get(label) ?? []
    existing.push(...section.points)
    rows.set(label, existing)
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

function orderedLabels(labels: Iterable<string>): string[] {
  const present = new Set(labels)
  const ordered = ROW_ORDER.filter((label) => present.has(label))
  const rest = [...present].filter((label) => !ROW_ORDER.includes(label)).sort()
  return [...ordered, ...rest]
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
    return (sections ?? []).some((section) => section.points.length > 0) ? [column.id] : []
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
  const grouped = {
    srt: pointsByRow(audg.speechReception),
    speechDiscrimination: pointsByRow(audg.speechDiscrimination),
    speechMcl: pointsByRow(audg.speechMostComfortableLevel),
    speechUcl: pointsByRow(audg.speechUncomfortableLevel),
    weber: new Map<string, SpeechPoint[]>(),
  }
  const weber = weberText(audg)
  const labels = new Set<string>()
  for (const id of columnIds) {
    if (id === 'weber') {
      labels.add('Binaural')
      continue
    }
    for (const label of grouped[id].keys()) labels.add(label)
  }
  const columns = COLUMN_DEFS.filter((column) => columnIds.includes(column.id)).map((column) => ({
    id: column.id,
    label: column.label,
  }))
  const rows = orderedLabels(labels).map((label) => ({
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
