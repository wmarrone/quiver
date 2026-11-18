import {
  AUDG_BOUNDED_TOKEN_PATTERN,
  audgDataV1Schema,
  audgEarV1Schema,
  audgSpeechPointV1Schema,
  audgSpeechSectionV1Schema,
  audgStimulusOutputSchema,
  canonicalizeTonePointStatus,
  formatAudgConversionSource,
  hearingLevelDb,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  sanitizeAudgTonePointConversion,
  type AudgConversionSource,
  type AudgDataV1,
  type AudgEarV1,
  type AudgStimulusOutput,
  type AudgTonePointStatus,
} from '@quiver/types'

export {
  audgDataV1Schema,
  audgEarV1Schema,
  audgSpeechPointV1Schema,
  audgSpeechSectionV1Schema,
  audgStimulusOutputSchema,
  canonicalizeTonePointStatus,
  formatAudgConversionSource,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  type AudgConversionSource,
  type AudgDataV1,
  type AudgEarV1,
  type AudgStimulusOutput,
  type AudgTonePointStatus,
}

/** ANSI S3.21 / ASHA symbols for audiogram plotting. */
export type AudiogramSymbolKind =
  | 'ac_right_circle'
  | 'ac_right_triangle'
  | 'ac_left_cross'
  | 'ac_left_square'
  | 'bc_right_bracket'
  | 'bc_right_bracket_masked'
  | 'bc_left_bracket'
  | 'bc_left_bracket_masked'
  | 'sf'
  | 'binaural'
  | 'unknown_circle'
  | 'unknown_cross'
  | 'unknown_square'
  | 'status_marker'

export type AudiogramStatusMarkerLabel = 'CNT' | 'DNT' | 'NM' | 'Unrecognized'

export type AudiogramChartPoint = {
  frequencyHz: number
  /** Null breaks the threshold line. A status marker does not use the placeholder level. */
  levelDb: number | null
  status: string
  masked: boolean
  symbolKind: AudiogramSymbolKind
  noResponse: boolean
  statusLabel?: AudiogramStatusMarkerLabel
  converted?: boolean
  conversionSource?: AudgConversionSource
}

export type AudiogramChartSeries = {
  key: string
  label: string
  /** Optional compact label for horizontal chart legends when card context already names the condition. */
  legendLabel?: string
  earSide: AudgEarV1['earSide']
  stimulusOutput?: AudgEarV1['stimulusOutput']
  transducer?: AudgEarV1['transducer']
  hearingInstrumentCondition?: AudgEarV1['hearingInstrumentCondition']
  color: string
  /** Renders reference series subdued so active condition traces stand out. */
  muted?: boolean
  points: AudiogramChartPoint[]
}

export type ToChartSeriesOptions = {
  condition?: 'all' | 'unaided' | 'aided'
}

/** Count-the-dots speech energy dot plotted in audiogram coordinates. */
export type AudiogramSpeechDot = {
  frequencyHz: number
  levelDbHl: number
  audible: boolean
}

/** Better-ear effective threshold curve for count-the-dots (dB HL). */
export type AudiogramSpeechThresholdPoint = {
  frequencyHz: number
  levelDbHl: number
}

/**
 * Clinical plot aspect: 6 octaves (125–8 kHz) × 20 dB/octave vs 130 dB vertical range (−10–120).
 * width / height = (6 × 20) / 130 = 120/130.
 */
export const AUDIOGRAM_CLINICAL_ASPECT_RATIO = '120/130'

export const AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ = [125, 250, 500, 1000, 2000, 4000, 8000] as const

export const AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ = [750, 1500, 3000, 6000] as const

export const AUDIOGRAM_FREQUENCY_TICKS_HZ = [
  125, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 6000, 8000,
] as const

export const AUDIOGRAM_FREQUENCY_DOMAIN: [number, number] = [125, 8000]

export const AUDIOGRAM_DB_HL_TICKS = [
  -10, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
] as const

export const AUDIOGRAM_DB_HL_DOMAIN: [number, number] = [-10, 120]

/**
 * Fixed Y for CNT, DNT, NotMeasurable, and Unrecognized marks.
 * Inside the plot, along the bottom, and never the placeholder level.
 */
export const AUDIOGRAM_STATUS_MARKER_LANE_DB = 112

/** Clamp speech-overlay dB HL to the audiogram plot range (SPL→HL can fall below −10). */
export function clampAudiogramDbHl(levelDbHl: number): number {
  return Math.max(AUDIOGRAM_DB_HL_DOMAIN[0], Math.min(AUDIOGRAM_DB_HL_DOMAIN[1], levelDbHl))
}

export const AUDIOGRAM_EAR_COLORS = {
  left: '#0000FF',
  right: '#FF0000',
} as const

export const AUDIOGRAM_REFERENCE_EAR_COLORS = {
  left: '#64748b',
  right: '#9ca3af',
} as const

export const AUDIOGRAM_SEVERITY_BANDS = [
  { y1: -10, y2: 15, label: 'Normal', fill: '#94a3b8', fillOpacity: 0.06 },
  { y1: 16, y2: 25, label: 'Slight', fill: '#94a3b8', fillOpacity: 0.08 },
  { y1: 26, y2: 40, label: 'Mild', fill: '#fbbf24', fillOpacity: 0.08 },
  { y1: 41, y2: 55, label: 'Moderate', fill: '#fb923c', fillOpacity: 0.09 },
  { y1: 56, y2: 70, label: 'Moderately severe', fill: '#f97316', fillOpacity: 0.1 },
  { y1: 71, y2: 90, label: 'Severe', fill: '#ef4444', fillOpacity: 0.1 },
  { y1: 91, y2: 120, label: 'Profound', fill: '#dc2626', fillOpacity: 0.11 },
] as const

/** @deprecated Use AUDIOGRAM_FREQUENCY_TICKS_HZ */
export const STANDARD_AUDIO_FREQS_HZ = AUDIOGRAM_FREQUENCY_TICKS_HZ

const KNOWN_STIMULUS = new Set(['AC', 'BC', 'SF', 'OTHER'])
const KNOWN_EAR = new Set(['left', 'right', 'binaural', 'unknown'])
const KNOWN_LEVEL_UNIT = new Set(['hl', 'spl', 'unknown'])
const KNOWN_LATERALIZATION = new Set(['left', 'right', 'midline', 'unknown'])
const KNOWN_TRANSDUCER = new Set(['headphone', 'insert', 'bone', 'sound_field'])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value != null && !Array.isArray(value)
}

function tolerateTonePoint(point: unknown): unknown {
  if (!isPlainRecord(point)) return point
  const next: Record<string, unknown> = {
    ...point,
    status: canonicalizeTonePointStatus(point.status),
  }
  if ('levelUnit' in point) {
    if (typeof point.levelUnit !== 'string' || !KNOWN_LEVEL_UNIT.has(point.levelUnit)) {
      next.levelUnit = 'unknown'
    }
  }
  if ('earphoneModel' in point) {
    if (
      typeof point.earphoneModel !== 'string' ||
      !AUDG_BOUNDED_TOKEN_PATTERN.test(point.earphoneModel)
    ) {
      delete next.earphoneModel
    }
  }
  return sanitizeAudgTonePointConversion(next)
}

function tolerateSection(section: unknown): unknown {
  if (!isPlainRecord(section)) return section
  const next = { ...section }
  if (typeof next.stimulusOutput === 'string' && !KNOWN_STIMULUS.has(next.stimulusOutput)) {
    next.stimulusOutput = 'OTHER'
  }
  if (typeof next.earSide === 'string' && !KNOWN_EAR.has(next.earSide)) {
    next.earSide = 'unknown'
  }
  if (
    'earphoneModel' in next &&
    (typeof next.earphoneModel !== 'string' || !AUDG_BOUNDED_TOKEN_PATTERN.test(next.earphoneModel))
  ) {
    delete next.earphoneModel
  }
  return next
}

function tolerateToneSection(section: unknown): unknown {
  const next = tolerateSection(section)
  if (!isPlainRecord(next) || !Array.isArray(next.tonePoints)) return next
  return { ...next, tonePoints: next.tonePoints.map(tolerateTonePoint) }
}

function dropUnknownTransducer(record: Record<string, unknown>): void {
  if (typeof record.transducer === 'string' && !KNOWN_TRANSDUCER.has(record.transducer)) {
    delete record.transducer
  }
}

function tolerateWeber(weber: unknown): unknown {
  if (!isPlainRecord(weber)) return weber
  const next: Record<string, unknown> = { ...weber }
  if (next.earSide !== 'binaural') next.earSide = 'binaural'
  dropUnknownTransducer(next)
  if (Array.isArray(next.points)) {
    next.points = next.points.map((point) => {
      if (!isPlainRecord(point)) return point
      if (
        typeof point.lateralization !== 'string' ||
        !KNOWN_LATERALIZATION.has(point.lateralization)
      ) {
        return { ...point, lateralization: 'unknown' }
      }
      return point
    })
  }
  return next
}

function tolerateAdditionalMasking(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows
  return rows.map((row) => {
    if (!isPlainRecord(row)) return row
    const next: Record<string, unknown> = { ...row }
    if (typeof next.earSide === 'string' && !KNOWN_EAR.has(next.earSide)) {
      next.earSide = 'unknown'
    }
    if (typeof next.stimulusOutput === 'string' && !KNOWN_STIMULUS.has(next.stimulusOutput)) {
      next.stimulusOutput = 'OTHER'
    }
    dropUnknownTransducer(next)
    return next
  })
}

function tolerateAudgEnums(data: unknown): unknown {
  if (!isPlainRecord(data)) return data
  const next: Record<string, unknown> = { ...data }
  for (const key of ['ears', 'speechDiscrimination', 'speechReception', 'uncomfortableLevel']) {
    const sections = next[key]
    if (!Array.isArray(sections)) continue
    const toneSection = key === 'ears' || key === 'uncomfortableLevel'
    next[key] = sections.map(toneSection ? tolerateToneSection : tolerateSection)
  }
  if (next.weber != null) next.weber = tolerateWeber(next.weber)
  if (next.additionalMasking != null) {
    next.additionalMasking = tolerateAdditionalMasking(next.additionalMasking)
  }
  return next
}

export function parseAudgData(data: unknown): AudgDataV1 | null {
  const result = audgDataV1Schema.safeParse(tolerateAudgEnums(data))
  return result.success ? result.data : null
}

function isChartableFrequency(frequencyHz: number): boolean {
  return Number.isFinite(frequencyHz) && frequencyHz > 0
}

function chartHearingLevel(point: {
  levelDb?: number | null
  levelUnit?: 'hl' | 'spl' | 'unknown' | null
  hearingLevelDbConverted?: number | null
  conversion?: unknown
  conversionWithheld?: unknown
}): number | null {
  if (point.levelDb == null || !Number.isFinite(point.levelDb)) return null
  return hearingLevelDb(point)
}

export function hasPlottableAudiogram(data: unknown): boolean {
  const audg = parseAudgData(data)
  if (audg == null) return false
  return audg.ears.some((ear) =>
    ear.tonePoints.some((p) => {
      if (!isChartableFrequency(p.frequencyHz)) return false
      if (!isToneThreshold(p.status)) return true
      return chartHearingLevel(p) != null
    }),
  )
}

export function tonePointStatusMarkerLabel(status: string): AudiogramStatusMarkerLabel | null {
  const canonical = canonicalizeTonePointStatus(status)
  if (canonical === 'CouldNotTest') return 'CNT'
  if (canonical === 'DidNotTest') return 'DNT'
  if (canonical === 'NotMeasurable') return 'NM'
  if (canonical === 'Unrecognized') return 'Unrecognized'
  return null
}

export function audiogramPointCaption(point: AudiogramChartPoint): {
  levelText: string | null
  statusText: string
} {
  if (point.symbolKind === 'status_marker') {
    return { levelText: null, statusText: point.statusLabel ?? point.status }
  }
  const baseStatus = point.noResponse ? 'No response' : point.status
  const conversionNote =
    point.converted === true && point.conversionSource != null
      ? ` (converted from dB SPL, ${formatAudgConversionSource(point.conversionSource)})`
      : ''
  return {
    levelText: point.levelDb == null ? null : `${point.levelDb} dB HL`,
    statusText: `${baseStatus}${conversionNote}`,
  }
}

function withheldCounts(audg: AudgDataV1): { spl: number; unknown: number } {
  let spl = 0
  let unknown = 0
  for (const ear of audg.ears) {
    for (const point of ear.tonePoints) {
      if (!isChartableFrequency(point.frequencyHz) || chartHearingLevel(point) != null) continue
      if (point.levelDb == null || !Number.isFinite(point.levelDb)) continue
      if (point.levelUnit === 'spl') spl += 1
      else if (point.levelUnit === 'unknown') unknown += 1
    }
  }
  return { spl, unknown }
}

function withheldCountPhrase(count: number, phrase: string): string {
  const noun = count === 1 ? 'point' : 'points'
  return `${count} ${noun} withheld (${phrase})`
}

/** Caption for levels left off the dB HL chart. The vendor token is not included. */
export function withheldLevelNote(audg: AudgDataV1): string | null {
  const { spl, unknown } = withheldCounts(audg)
  const parts: string[] = []
  if (spl > 0) parts.push(withheldCountPhrase(spl, 'dB SPL'))
  if (unknown > 0) parts.push(withheldCountPhrase(unknown, 'level unit not recognised'))
  if (parts.length === 0) return null
  return `${parts.join('. ')}.`
}

export type WithheldSplRow = {
  label: string
  frequencyHz: number
  levelDb: number
}

/** SPL levels withheld from the dB HL table. Unknown units are counted, not listed here. */
export function withheldSplRows(audg: AudgDataV1): WithheldSplRow[] {
  const rows: WithheldSplRow[] = []
  for (const [index, ear] of audg.ears.entries()) {
    for (const point of ear.tonePoints) {
      if (point.levelUnit !== 'spl') continue
      if (chartHearingLevel(point) != null) continue
      if (!isChartableFrequency(point.frequencyHz) || point.levelDb == null) continue
      if (!Number.isFinite(point.levelDb)) continue
      rows.push({
        label: earDisplayLabel(
          ear.earSide,
          index,
          ear.stimulusOutput,
          ear.transducer,
          ear.hearingInstrumentCondition,
        ),
        frequencyHz: point.frequencyHz,
        levelDb: point.levelDb,
      })
    }
  }
  return rows
}

function unknownSymbol(params: {
  masked: boolean
  earSide: AudgEarV1['earSide']
  unknownEarHint?: 'left' | 'right'
}): AudiogramSymbolKind {
  if (params.masked) return 'unknown_square'
  if (params.earSide === 'right' || params.unknownEarHint === 'right') return 'unknown_circle'
  if (params.earSide === 'left' || params.unknownEarHint === 'left') return 'unknown_cross'
  return 'unknown_circle'
}

export function resolvePointSymbol(params: {
  earSide: AudgEarV1['earSide']
  stimulusOutput?: AudgEarV1['stimulusOutput']
  masked: boolean
  unknownEarHint?: 'left' | 'right'
}): AudiogramSymbolKind {
  if (params.earSide === 'binaural') return 'binaural'
  if (params.stimulusOutput === 'SF') return 'sf'
  if (params.stimulusOutput !== 'AC' && params.stimulusOutput !== 'BC') {
    return unknownSymbol(params)
  }
  if (params.earSide === 'unknown') return unknownSymbol(params)

  if (params.stimulusOutput === 'BC') {
    if (params.earSide === 'right') {
      return params.masked ? 'bc_right_bracket_masked' : 'bc_right_bracket'
    }
    return params.masked ? 'bc_left_bracket_masked' : 'bc_left_bracket'
  }

  if (params.earSide === 'right') {
    return params.masked ? 'ac_right_triangle' : 'ac_right_circle'
  }
  return params.masked ? 'ac_left_square' : 'ac_left_cross'
}

export function earDisplayLabel(
  earSide: AudgEarV1['earSide'],
  index: number,
  stimulusOutput?: AudgEarV1['stimulusOutput'],
  transducer?: AudgEarV1['transducer'],
  hearingInstrumentCondition?: AudgEarV1['hearingInstrumentCondition'],
): string {
  const aidedSuffix = isAidedHearingInstrumentCondition(hearingInstrumentCondition)
    ? ' (aided)'
    : ''
  if (earSide === 'binaural') return `Binaural${aidedSuffix}`
  const earName = earSide === 'left' ? 'Left' : earSide === 'right' ? 'Right' : `Ear ${index + 1}`
  if (stimulusOutput === 'AC' && transducer === 'headphone') {
    return `${earName} AC, headphone${aidedSuffix}`
  }
  if (stimulusOutput === 'AC' && transducer === 'insert') {
    return `${earName} AC, insert${aidedSuffix}`
  }
  if (stimulusOutput === 'AC') return `${earName} AC${aidedSuffix}`
  if (stimulusOutput === 'SF') return `${earName} SF${aidedSuffix}`
  if (stimulusOutput === 'BC') return `${earName} BC${aidedSuffix}`
  return `${earName}${aidedSuffix}`
}

function seriesColor(earSide: AudgEarV1['earSide'], unknownIndex: number): string {
  if (earSide === 'left') return AUDIOGRAM_EAR_COLORS.left
  if (earSide === 'right') return AUDIOGRAM_EAR_COLORS.right
  if (unknownIndex === 0) return AUDIOGRAM_EAR_COLORS.left
  if (unknownIndex === 1) return AUDIOGRAM_EAR_COLORS.right
  return '#333333'
}

function unknownEarHint(unknownIndex: number): 'left' | 'right' | undefined {
  if (unknownIndex === 0) return 'left'
  if (unknownIndex === 1) return 'right'
  return undefined
}

export function toChartSeries(
  audg: AudgDataV1,
  options?: ToChartSeriesOptions,
): AudiogramChartSeries[] {
  const conditionFilter = options?.condition ?? 'all'
  let unknownIndex = 0
  const results: AudiogramChartSeries[] = []
  for (const [index, ear] of audg.ears.entries()) {
    const aided = isAidedHearingInstrumentCondition(ear.hearingInstrumentCondition)
    if (conditionFilter === 'unaided' && aided) continue
    if (conditionFilter === 'aided' && !aided) continue

    const rawPoints = ear.tonePoints
      .flatMap((p) => {
        if (!isChartableFrequency(p.frequencyHz)) return []
        if (!isToneThreshold(p.status)) return [p]
        const level = chartHearingLevel(p)
        if (level == null) return []
        return [{ ...p, levelDb: level }]
      })
      .sort((a, b) => a.frequencyHz - b.frequencyHz)
    if (rawPoints.length === 0) continue

    const earIndex = ear.earSide === 'unknown' ? unknownIndex++ : index
    const hint = ear.earSide === 'unknown' ? unknownEarHint(earIndex) : undefined
    const points: AudiogramChartPoint[] = []
    for (const p of rawPoints) {
      const status = canonicalizeTonePointStatus(p.status)
      if (!isToneThreshold(status)) {
        points.push({
          frequencyHz: p.frequencyHz,
          levelDb: null,
          status,
          masked: p.masked,
          noResponse: false,
          symbolKind: 'status_marker',
          statusLabel: tonePointStatusMarkerLabel(status) ?? 'Unrecognized',
        })
        continue
      }
      if (p.levelDb == null || !Number.isFinite(p.levelDb)) continue
      const isConverted = p.levelUnit === 'spl' && p.conversion != null
      points.push({
        frequencyHz: p.frequencyHz,
        levelDb: p.levelDb,
        status,
        masked: p.masked,
        noResponse: isNoResponseStatus(p.status),
        symbolKind: resolvePointSymbol({
          earSide: ear.earSide,
          stimulusOutput: ear.stimulusOutput,
          masked: p.masked,
          unknownEarHint: hint,
        }),
        ...(isConverted ? { converted: true, conversionSource: p.conversion!.source } : {}),
      })
    }
    if (points.length === 0) continue

    const conditionTag = aided ? 'aided' : 'unaided'
    const key = `${ear.earSide}-${ear.stimulusOutput ?? 'na'}-${conditionTag}-${index}`
    results.push({
      key,
      label: earDisplayLabel(
        ear.earSide,
        earIndex,
        ear.stimulusOutput,
        ear.transducer,
        ear.hearingInstrumentCondition,
      ),
      earSide: ear.earSide,
      stimulusOutput: ear.stimulusOutput,
      transducer: ear.transducer,
      hearingInstrumentCondition: ear.hearingInstrumentCondition,
      color: seriesColor(ear.earSide, earIndex),
      points,
    })
  }
  return results
}

export function audiogramFrequencyAxisTicks(): number[] {
  return [...AUDIOGRAM_FREQUENCY_TICKS_HZ]
}

export function audiogramDbHlAxisTicks(): number[] {
  return [...AUDIOGRAM_DB_HL_TICKS]
}

/** @deprecated Use audiogramFrequencyAxisTicks */
export function frequencyTickValues(_series: AudiogramChartSeries[]): number[] {
  return audiogramFrequencyAxisTicks()
}

export function formatFrequencyHz(hz: number): string {
  return String(hz)
}

/** Recharts frequency tick. Accepts the numeric tick or the string Recharts sometimes passes. */
export function formatAudiogramFrequencyTick(value: unknown): string {
  return formatFrequencyHz(Number(value))
}
