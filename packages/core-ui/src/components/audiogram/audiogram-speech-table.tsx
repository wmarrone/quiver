'use client'

import {
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  type AudgDataV1,
  type AudgWeberLateralization,
} from '@quiver/types'

import { earDisplayLabel } from './audg-data.js'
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
  noiseRank: number
  conductionRank: number
  earRank: number
}

const WEBER_ROW_META: SpeechRowMeta = {
  label: 'Binaural',
  aidedRank: 0,
  noiseRank: 0,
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

function conductionSortRank(
  stimulusOutput: SpeechSection['stimulusOutput'],
  transducer: SpeechSection['transducer'],
): number {
  if (stimulusOutput === 'AC' && transducer === 'headphone') return 0
  if (stimulusOutput === 'AC' && transducer === 'insert') return 1
  if (stimulusOutput === 'AC') return 2
  if (stimulusOutput === 'BC') return 3
  if (stimulusOutput === 'SF') return 4
  return 5
}

function earSortRank(earSide: SpeechSection['earSide']): number {
  if (earSide === 'right') return 0
  if (earSide === 'left') return 1
  if (earSide === 'binaural') return 2
  return 3
}

function conditionToken(section: SpeechSection, ...keys: string[]): string | null {
  const conditions = section.conditions
  if (conditions == null) return null
  for (const key of keys) {
    const raw = conditions[key]
    if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim()
  }
  return null
}

function normalizedConditionToken(section: SpeechSection, ...keys: string[]): string | null {
  const token = conditionToken(section, ...keys)
  return token == null ? null : token.toLowerCase()
}

function baseRowLabel(section: SpeechSection, index: number): string {
  return earDisplayLabel(
    section.earSide,
    index,
    section.stimulusOutput,
    section.transducer,
    section.hearingInstrumentCondition,
    { includeBinauralConduction: true },
  )
}

function quietDiscriminationBaseLabels(sections: SpeechSection[] | undefined): Set<string> {
  const quiet = new Set<string>()
  for (const [index, section] of (sections ?? []).entries()) {
    if (!isDisplayableSpeechSection(section)) continue
    const maskType = normalizedConditionToken(section, 'MaskingSignalType', 'maskingSignalType')
    if (maskType === 'nosignalapplied') {
      quiet.add(baseRowLabel(section, index))
    }
  }
  return quiet
}

function isInNoiseDiscrimination(
  section: SpeechSection,
  index: number,
  quietBaseLabels: ReadonlySet<string>,
): boolean {
  const maskType = normalizedConditionToken(section, 'MaskingSignalType', 'maskingSignalType')
  if (maskType !== 'speechnoise') return false
  const stimOut = normalizedConditionToken(section, 'StimulusSignalOutput', 'stimulusSignalOutput')
  const maskOut = normalizedConditionToken(section, 'MaskingSignalOutput', 'maskingSignalOutput')
  if (stimOut != null && maskOut === stimOut) return true
  if (maskOut == null || maskOut === 'nosignaloutput') return true
  return quietBaseLabels.has(baseRowLabel(section, index))
}

function rowMeta(section: SpeechSection, index: number, inNoise = false): SpeechRowMeta {
  const aided = isAidedHearingInstrumentCondition(section.hearingInstrumentCondition)
  const base = baseRowLabel(section, index)
  return {
    label: inNoise ? `${base} (in noise)` : base,
    aidedRank: aided ? 1 : 0,
    noiseRank: inNoise ? 1 : 0,
    conductionRank: conductionSortRank(section.stimulusOutput, section.transducer),
    earRank: earSortRank(section.earSide),
  }
}

function speechThresholdTag(section: SpeechSection): 'SRT' | 'SDT' | 'SAT' | null {
  const token = normalizedConditionToken(section, 'SpeechThresholdType', 'speechThresholdType')
  if (token === 'srt') return 'SRT'
  if (token === 'sdt') return 'SDT'
  if (token === 'sat') return 'SAT'
  return null
}

const AUXILIARY_LABELS: Record<string, string> = {
  monosyllabicwords: 'Mono-syllabic',
  multisyllabicwords: 'Multi-syllabic',
  numerals: 'Numerals',
  sentencematerial: 'Sentences',
  spondaicwords: 'Spondaic',
  phoneticallybalanced: 'PB',
  conversationalspeech: 'Conversational',
}

function speechAuxiliaryLabel(section: SpeechSection): string | null {
  const token = normalizedConditionToken(section, 'StimulusAuxiliary', 'stimulusAuxiliary')
  return token == null ? null : (AUXILIARY_LABELS[token] ?? null)
}

function withStatus(body: string, status: string | undefined): string {
  const trimmed = status?.trim()
  if (trimmed == null || trimmed.length === 0) return body
  const lower = trimmed.toLowerCase().replace(/\s+/g, '')
  if (lower === 'normal' || lower === 'unknown' || lower === 'alwaysresponse') return body
  if (isNoResponseStatus(trimmed)) return `${body} NR`
  return `${body} ${trimmed}`
}

function speechMaskingApplied(section: SpeechSection): boolean {
  const weighting = normalizedConditionToken(section, 'MaskingdBWeighting', 'maskingdBWeighting')
  if (weighting === 'nodbweighting') return false
  const maskType = normalizedConditionToken(section, 'MaskingSignalType', 'maskingSignalType')
  const maskOut = normalizedConditionToken(section, 'MaskingSignalOutput', 'maskingSignalOutput')
  if (maskType === 'nosignalapplied' && maskOut === 'nosignaloutput') return false
  return true
}

function formatMaskTag(maskLevel: number | null): string | null {
  return maskLevel != null ? `mask ${maskLevel}` : null
}

function formatLevelPoint(
  point: SpeechPoint,
  showZeroScore: boolean,
  showMasking: boolean,
): string {
  const level = finiteInRange(point.stimulusLevelDb, -20, 140)
  const score = finiteInRange(point.scorePercent, 0, 100)
  const mask = showMasking ? finiteInRange(point.maskingLevelDb, -20, 140) : null
  const isNr = point.status != null && isNoResponseStatus(point.status)
  const includeScore = score != null && (score > 0 || (showZeroScore && !isNr))
  const details: string[] = []
  if (includeScore) details.push(`${score}%`)
  const maskTag = formatMaskTag(mask)
  if (maskTag != null) details.push(maskTag)

  let body = level == null ? MISSING : String(level)
  if (details.length > 0) {
    body = level == null ? details.join(', ') : `${level} (${details.join(', ')})`
  }
  const primary = withStatus(body, point.status)

  const amp = showMasking ? point.additionalMaskingPoint : undefined
  const ampLevel = amp != null ? finiteInRange(amp.stimulusLevelDb, -20, 140) : null
  if (amp == null || ampLevel == null) return primary
  const ampMaskTag = formatMaskTag(finiteInRange(amp.maskingLevelDb, -20, 140))
  const ampBase = ampMaskTag != null ? `${ampLevel} (${ampMaskTag})` : String(ampLevel)
  return `${primary}, add'l ${withStatus(ampBase, amp.status)}`
}

function levelCellForSections(
  sections: SpeechSection[],
  columnId: 'srt' | 'speechMcl' | 'speechUcl',
  columnHasPositiveScore: boolean,
  maskingOn: boolean,
): string {
  if (sections.length === 0) return MISSING
  const hasNonSrtThreshold =
    columnId === 'srt' &&
    sections.some((section) => {
      const tag = speechThresholdTag(section)
      return tag === 'SDT' || tag === 'SAT'
    })
  const auxLabels = new Set(
    sections.map(speechAuxiliaryLabel).filter((label): label is string => label != null),
  )
  const labelByAux = columnId === 'srt' && !hasNonSrtThreshold && auxLabels.size > 1

  return sections
    .map((section) => {
      const tag = speechThresholdTag(section)
      const isDetection = tag === 'SDT' || tag === 'SAT'
      const showZeroScore = columnId === 'srt' && !isDetection && columnHasPositiveScore
      const showMasking = maskingOn && speechMaskingApplied(section)
      const formatted = section.points
        .map((point) => formatLevelPoint(point, showZeroScore, showMasking))
        .join(', ')
      if (hasNonSrtThreshold) return `${tag ?? 'SRT'}: ${formatted}`
      if (labelByAux) {
        const aux = speechAuxiliaryLabel(section)
        return aux != null ? `${aux}: ${formatted}` : formatted
      }
      return formatted
    })
    .join(hasNonSrtThreshold || labelByAux ? '; ' : ', ')
}

function formatDiscriminationEntry(
  level: number | null,
  score: number | null,
  mask: number | null,
  status: string | undefined,
  isSdt: boolean,
): string {
  const isNr = status != null && isNoResponseStatus(status)
  const maskSuffix = mask != null ? ` (mask ${mask})` : ''
  if (isSdt && level != null && (score == null || score === 0)) {
    return `${withStatus(String(level), status)}${maskSuffix}`
  }
  if (isNr && level != null && (score == null || score === 0)) {
    return `NR at ${level}${maskSuffix}`
  }
  let body = MISSING
  if (score != null && level != null) body = `${score} at ${level}`
  else if (score != null) body = String(score)
  else if (level != null) body = String(level)
  return `${withStatus(body, status)}${maskSuffix}`
}

function discriminationCellForSections(sections: SpeechSection[], maskingOn: boolean): string {
  if (sections.length === 0) return MISSING
  const auxLabels = new Set(
    sections.map(speechAuxiliaryLabel).filter((label): label is string => label != null),
  )
  const hasSdt = sections.some((section) => speechThresholdTag(section) === 'SDT')
  const labelByAux = !hasSdt && auxLabels.size > 1

  return sections
    .map((section) => {
      const isSdt = speechThresholdTag(section) === 'SDT'
      const showMasking = maskingOn && speechMaskingApplied(section)
      const formatted = section.points
        .map((point) => {
          const level = finiteInRange(point.stimulusLevelDb, -20, 140)
          const score = finiteInRange(point.scorePercent, 0, 100)
          const mask = showMasking ? finiteInRange(point.maskingLevelDb, -20, 140) : null
          const primary = formatDiscriminationEntry(level, score, mask, point.status, isSdt)
          const amp = maskingOn ? point.additionalMaskingPoint : undefined
          const ampLevel = amp != null ? finiteInRange(amp.stimulusLevelDb, -20, 140) : null
          if (amp == null || ampLevel == null) return primary
          const ampMask = finiteInRange(amp.maskingLevelDb, -20, 140)
          const additional = formatDiscriminationEntry(ampLevel, score, ampMask, amp.status, isSdt)
          return `${primary}, add'l ${additional}`
        })
        .join(', ')
      if (isSdt) return `SDT: ${formatted}`
      if (labelByAux) {
        const aux = speechAuxiliaryLabel(section)
        return aux != null ? `${aux}: ${formatted}` : formatted
      }
      return formatted
    })
    .join(sections.length > 1 ? '; ' : ', ')
}

function sectionsByRow(
  sections: SpeechSection[] | undefined,
  metaByLabel: Map<string, SpeechRowMeta>,
  detectNoise: boolean,
): Map<string, SpeechSection[]> {
  const rows = new Map<string, SpeechSection[]>()
  const quietLabels = detectNoise ? quietDiscriminationBaseLabels(sections) : new Set<string>()
  for (const [index, section] of (sections ?? []).entries()) {
    if (!isDisplayableSpeechSection(section)) continue
    const inNoise = detectNoise && isInNoiseDiscrimination(section, index, quietLabels)
    const meta = rowMeta(section, index, inNoise)
    if (!metaByLabel.has(meta.label)) metaByLabel.set(meta.label, meta)
    const existing = rows.get(meta.label) ?? []
    existing.push(section)
    rows.set(meta.label, existing)
  }
  return rows
}

function hasPositiveScoreInSections(sections: SpeechSection[] | undefined): boolean {
  for (const section of sections ?? []) {
    if (!isDisplayableSpeechSection(section)) continue
    for (const point of section.points) {
      const score = finiteInRange(point.scorePercent, 0, 100)
      if (score != null && score > 0) return true
    }
  }
  return false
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
        a.noiseRank - b.noiseRank ||
        a.conductionRank - b.conductionRank ||
        a.earRank - b.earRank ||
        a.label.localeCompare(b.label),
    )
    .map((meta) => meta.label)
}

function cellFor(
  id: ColumnId,
  label: string,
  grouped: Record<ColumnId, Map<string, SpeechSection[]>>,
  weber: string | null,
  srtHasPositiveScore: boolean,
  maskingOn: boolean,
): string {
  if (id === 'weber') return label === 'Binaural' && weber != null ? weber : MISSING
  const sections = grouped[id].get(label) ?? []
  if (id === 'speechDiscrimination') return discriminationCellForSections(sections, maskingOn)
  return levelCellForSections(sections, id, id === 'srt' && srtHasPositiveScore, maskingOn)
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
  const grouped: Record<ColumnId, Map<string, SpeechSection[]>> = {
    srt: sectionsByRow(audg.speechReception, metaByLabel, false),
    speechDiscrimination: sectionsByRow(audg.speechDiscrimination, metaByLabel, true),
    speechMcl: sectionsByRow(audg.speechMostComfortableLevel, metaByLabel, false),
    speechUcl: sectionsByRow(audg.speechUncomfortableLevel, metaByLabel, false),
    weber: new Map<string, SpeechSection[]>(),
  }
  const weber = weberText(audg)
  const srtHasPositiveScore = hasPositiveScoreInSections(audg.speechReception)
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
    cells: columns.map((column) =>
      cellFor(column.id, label, grouped, weber, srtHasPositiveScore, key.masking),
    ),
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
