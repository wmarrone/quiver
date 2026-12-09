import {
  AUDIOGRAM_SEVERITY_BAND_DEFS,
  audgDataV1Schema,
  audgEarV1Schema,
  audgSpeechPointV1Schema,
  audgSpeechSectionV1Schema,
  audgStimulusOutputSchema,
  canonicalizeTonePointStatus,
  hearingLevelDb,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  type AudgDataV1,
  type AudgEarV1,
  type AudgStimulusOutput,
  type AudgTonePointStatus,
  type AudiogramSeverityLabel,
} from '@quiver/types'

import { tolerateAudgEnums } from './audg-parse-tolerate.js'
import { audgHasRetainedComfortSpeechOrWeber } from './audiogram-retained-measures.js'

export {
  audgDataV1Schema,
  audgEarV1Schema,
  audgSpeechPointV1Schema,
  audgSpeechSectionV1Schema,
  audgStimulusOutputSchema,
  canonicalizeTonePointStatus,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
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
  | 'sf_masked'
  | 'sf_aided'
  | 'sf_aided_masked'
  | 'binaural'
  | 'binaural_masked'
  | 'binaural_bc'
  | 'binaural_bc_masked'
  | 'binaural_sf'
  | 'binaural_sf_masked'
  | 'binaural_sf_aided'
  | 'binaural_sf_aided_masked'
  | 'unknown_circle'
  | 'unknown_cross'
  | 'unknown_square'
  | 'status_marker'

export type AudiogramSymbolCategory = 'ac' | 'bc' | 'sf' | 'binaural' | 'other'

export type AudiogramSymbolKindMeta = {
  category: AudiogramSymbolCategory
  masked: boolean
  aided: boolean
  /** True for wide threshold glyphs (AC O/X/△/□ and masked boxed SF/aided letters, 7px half-width). */
  wideGlyph: boolean
}

export const AUDIOGRAM_SYMBOL_META: Record<AudiogramSymbolKind, AudiogramSymbolKindMeta> = {
  ac_right_circle: { category: 'ac', masked: false, aided: false, wideGlyph: true },
  ac_right_triangle: { category: 'ac', masked: true, aided: false, wideGlyph: true },
  ac_left_cross: { category: 'ac', masked: false, aided: false, wideGlyph: true },
  ac_left_square: { category: 'ac', masked: true, aided: false, wideGlyph: true },
  bc_right_bracket: { category: 'bc', masked: false, aided: false, wideGlyph: false },
  bc_right_bracket_masked: { category: 'bc', masked: true, aided: false, wideGlyph: false },
  bc_left_bracket: { category: 'bc', masked: false, aided: false, wideGlyph: false },
  bc_left_bracket_masked: { category: 'bc', masked: true, aided: false, wideGlyph: false },
  sf: { category: 'sf', masked: false, aided: false, wideGlyph: false },
  sf_masked: { category: 'sf', masked: true, aided: false, wideGlyph: true },
  sf_aided: { category: 'sf', masked: false, aided: true, wideGlyph: false },
  sf_aided_masked: { category: 'sf', masked: true, aided: true, wideGlyph: true },
  binaural: { category: 'binaural', masked: false, aided: false, wideGlyph: false },
  binaural_masked: { category: 'binaural', masked: true, aided: false, wideGlyph: true },
  binaural_bc: { category: 'binaural', masked: false, aided: false, wideGlyph: false },
  binaural_bc_masked: { category: 'binaural', masked: true, aided: false, wideGlyph: true },
  binaural_sf: { category: 'binaural', masked: false, aided: false, wideGlyph: false },
  binaural_sf_masked: { category: 'binaural', masked: true, aided: false, wideGlyph: true },
  binaural_sf_aided: { category: 'binaural', masked: false, aided: true, wideGlyph: false },
  binaural_sf_aided_masked: { category: 'binaural', masked: true, aided: true, wideGlyph: true },
  unknown_circle: { category: 'other', masked: false, aided: false, wideGlyph: false },
  unknown_cross: { category: 'other', masked: false, aided: false, wideGlyph: false },
  unknown_square: { category: 'other', masked: false, aided: false, wideGlyph: false },
  status_marker: { category: 'other', masked: false, aided: false, wideGlyph: false },
}

export function audiogramEarSortRank(earSide: AudgEarV1['earSide']): number {
  if (earSide === 'right') return 0
  if (earSide === 'left') return 1
  if (earSide === 'binaural') return 2
  return 3
}

export function isSfSymbolKind(kind: AudiogramSymbolKind): boolean {
  return AUDIOGRAM_SYMBOL_META[kind].category === 'sf'
}

export function isBinauralSymbolKind(kind: AudiogramSymbolKind): boolean {
  return AUDIOGRAM_SYMBOL_META[kind].category === 'binaural'
}

export type AudiogramStatusMarkerLabel = 'CNT' | 'DNT' | 'NM' | 'Unrecognized'

export type AudiogramChartPoint = {
  frequencyHz: number
  /** Null breaks the threshold line. A status marker does not use the placeholder level. */
  levelDb: number | null
  status: string
  masked: boolean
  maskingLevelDb?: number
  symbolKind: AudiogramSymbolKind
  noResponse: boolean
  statusLabel?: AudiogramStatusMarkerLabel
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
  /** Companion Format 502 additional masked points plotted alongside primary thresholds. */
  isAdditionalMasking?: boolean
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

/** Clinical extended high-frequency ceiling; outlier frequencies above this do not stretch the x-axis. */
export const AUDIOGRAM_FREQUENCY_MAX_HZ = 20000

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

const AUDIOGRAM_SEVERITY_BAND_STYLES: Record<
  AudiogramSeverityLabel,
  { readonly fill: string; readonly fillOpacity: number }
> = {
  Normal: { fill: '#94a3b8', fillOpacity: 0.06 },
  Slight: { fill: '#94a3b8', fillOpacity: 0.08 },
  Mild: { fill: '#fbbf24', fillOpacity: 0.08 },
  Moderate: { fill: '#fb923c', fillOpacity: 0.09 },
  'Moderately severe': { fill: '#f97316', fillOpacity: 0.1 },
  Severe: { fill: '#ef4444', fillOpacity: 0.1 },
  Profound: { fill: '#dc2626', fillOpacity: 0.11 },
}

export const AUDIOGRAM_SEVERITY_BANDS = AUDIOGRAM_SEVERITY_BAND_DEFS.map((band) => ({
  ...band,
  ...AUDIOGRAM_SEVERITY_BAND_STYLES[band.label],
}))

/** @deprecated Use AUDIOGRAM_FREQUENCY_TICKS_HZ */
export const STANDARD_AUDIO_FREQS_HZ = AUDIOGRAM_FREQUENCY_TICKS_HZ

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
}): number | null {
  if (point.levelDb == null || !Number.isFinite(point.levelDb)) return null
  return hearingLevelDb({ levelDb: point.levelDb, levelUnit: point.levelUnit })
}

function earHasChartablePoint(audg: AudgDataV1): boolean {
  return audg.ears.some((ear) =>
    ear.tonePoints.some((p) => {
      if (!isChartableFrequency(p.frequencyHz)) return false
      if (!isToneThreshold(p.status)) return true
      return chartHearingLevel(p) != null
    }),
  )
}

export function hasPlottableAudiogram(data: unknown): boolean {
  const audg = parseAudgData(data)
  if (audg == null) return false
  if (earHasChartablePoint(audg)) return true
  return audgHasRetainedComfortSpeechOrWeber(audg)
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
  return {
    levelText: point.levelDb == null ? null : `${point.levelDb} dB HL`,
    statusText: point.noResponse
      ? 'No response'
      : point.status === 'AlwaysResponse'
        ? 'Always response'
        : point.status,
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

function resolveBinauralSymbol(params: {
  stimulusOutput?: AudgEarV1['stimulusOutput']
  masked: boolean
  aided?: boolean
}): AudiogramSymbolKind {
  if (params.stimulusOutput === 'BC') {
    return params.masked ? 'binaural_bc_masked' : 'binaural_bc'
  }
  if (params.stimulusOutput === 'SF') {
    if (params.aided) return params.masked ? 'binaural_sf_aided_masked' : 'binaural_sf_aided'
    return params.masked ? 'binaural_sf_masked' : 'binaural_sf'
  }
  return params.masked ? 'binaural_masked' : 'binaural'
}

export function resolvePointSymbol(params: {
  earSide: AudgEarV1['earSide']
  stimulusOutput?: AudgEarV1['stimulusOutput']
  masked: boolean
  aided?: boolean
  unknownEarHint?: 'left' | 'right'
}): AudiogramSymbolKind {
  if (params.earSide === 'binaural') return resolveBinauralSymbol(params)
  if (params.stimulusOutput === 'SF') {
    if (params.aided) return params.masked ? 'sf_aided_masked' : 'sf_aided'
    return params.masked ? 'sf_masked' : 'sf'
  }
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

export type EarDisplayLabelOptions = {
  /** When true, append conduction/transducer details to binaural labels (used by speech tables). */
  includeBinauralConduction?: boolean
}

export function earDisplayLabel(
  earSide: AudgEarV1['earSide'],
  index: number,
  stimulusOutput?: AudgEarV1['stimulusOutput'],
  transducer?: AudgEarV1['transducer'],
  hearingInstrumentCondition?: AudgEarV1['hearingInstrumentCondition'],
  options?: EarDisplayLabelOptions,
): string {
  const aidedSuffix = isAidedHearingInstrumentCondition(hearingInstrumentCondition)
    ? ' (aided)'
    : ''
  if (earSide === 'binaural' && !options?.includeBinauralConduction) {
    return `Binaural${aidedSuffix}`
  }
  const earName =
    earSide === 'left'
      ? 'Left'
      : earSide === 'right'
        ? 'Right'
        : earSide === 'binaural'
          ? 'Binaural'
          : `Ear ${index + 1}`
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

export function seriesColor(earSide: AudgEarV1['earSide'], unknownIndex: number): string {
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

function buildChartPoint(input: {
  frequencyHz: number
  levelDb: number | null | undefined
  rawStatus: string
  masked: boolean
  maskingLevelDb?: number
  ear: AudgEarV1
  aided: boolean
  hint: 'left' | 'right' | undefined
}): AudiogramChartPoint | null {
  const status = canonicalizeTonePointStatus(input.rawStatus)
  const maskingProp =
    input.maskingLevelDb != null && Number.isFinite(input.maskingLevelDb)
      ? { maskingLevelDb: input.maskingLevelDb }
      : {}
  if (!isToneThreshold(status)) {
    return {
      frequencyHz: input.frequencyHz,
      levelDb: null,
      status,
      masked: input.masked,
      ...maskingProp,
      noResponse: false,
      symbolKind: 'status_marker',
      statusLabel: tonePointStatusMarkerLabel(status) ?? 'Unrecognized',
    }
  }
  if (input.levelDb == null || !Number.isFinite(input.levelDb)) return null
  return {
    frequencyHz: input.frequencyHz,
    levelDb: input.levelDb,
    status,
    masked: input.masked,
    ...maskingProp,
    noResponse: isNoResponseStatus(status),
    symbolKind: resolvePointSymbol({
      earSide: input.ear.earSide,
      stimulusOutput: input.ear.stimulusOutput,
      masked: input.masked,
      aided: input.aided,
      unknownEarHint: input.hint,
    }),
  }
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
    const additionalPoints: AudiogramChartPoint[] = []
    for (const p of rawPoints) {
      const primary = buildChartPoint({
        frequencyHz: p.frequencyHz,
        levelDb: p.levelDb,
        rawStatus: p.status,
        masked: p.masked,
        maskingLevelDb: p.maskingLevelDb,
        ear,
        aided,
        hint,
      })
      if (primary != null) points.push(primary)

      const amp = p.additionalMaskingPoint
      if (amp != null) {
        const ampLevel = isToneThreshold(canonicalizeTonePointStatus(amp.status))
          ? chartHearingLevel({ levelDb: amp.levelDb, levelUnit: p.levelUnit })
          : null
        const additional = buildChartPoint({
          frequencyHz: p.frequencyHz,
          levelDb: ampLevel,
          rawStatus: amp.status,
          masked: true,
          maskingLevelDb: amp.maskingLevelDb,
          ear,
          aided,
          hint,
        })
        if (additional != null) additionalPoints.push(additional)
      }
    }
    if (points.length === 0 && additionalPoints.length === 0) continue

    const conditionTag = aided ? 'aided' : 'unaided'
    const key = `${ear.earSide}-${ear.stimulusOutput ?? 'na'}-${conditionTag}-${index}`
    const baseLabel = earDisplayLabel(
      ear.earSide,
      earIndex,
      ear.stimulusOutput,
      ear.transducer,
      ear.hearingInstrumentCondition,
      { includeBinauralConduction: true },
    )
    const color = seriesColor(ear.earSide, earIndex)
    if (points.length > 0) {
      results.push({
        key,
        label: baseLabel,
        earSide: ear.earSide,
        stimulusOutput: ear.stimulusOutput,
        transducer: ear.transducer,
        hearingInstrumentCondition: ear.hearingInstrumentCondition,
        color,
        points,
      })
    }
    if (additionalPoints.length > 0) {
      results.push({
        key: `${key}-additional`,
        label: `${baseLabel} (additional masked)`,
        earSide: ear.earSide,
        stimulusOutput: ear.stimulusOutput,
        transducer: ear.transducer,
        hearingInstrumentCondition: ear.hearingInstrumentCondition,
        color,
        isAdditionalMasking: true,
        points: additionalPoints,
      })
    }
  }
  return results
}

export type AudiogramFrequencyAxisConfig = {
  domain: [number, number]
  ticks: number[]
  octaveTicks: number[]
  interOctaveTicks: number[]
}

export function audiogramFrequencyAxisConfig(
  maxFrequencyHz?: number,
): AudiogramFrequencyAxisConfig {
  if (
    maxFrequencyHz == null ||
    !Number.isFinite(maxFrequencyHz) ||
    maxFrequencyHz <= AUDIOGRAM_FREQUENCY_DOMAIN[1]
  ) {
    return {
      domain: [...AUDIOGRAM_FREQUENCY_DOMAIN],
      ticks: [...AUDIOGRAM_FREQUENCY_TICKS_HZ],
      octaveTicks: [...AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ],
      interOctaveTicks: [...AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ],
    }
  }
  if (maxFrequencyHz <= 16000) {
    return {
      domain: [AUDIOGRAM_FREQUENCY_DOMAIN[0], 16000],
      ticks: [...AUDIOGRAM_FREQUENCY_TICKS_HZ, 12000, 16000],
      octaveTicks: [...AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ, 16000],
      interOctaveTicks: [...AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ, 12000],
    }
  }
  return {
    domain: [AUDIOGRAM_FREQUENCY_DOMAIN[0], AUDIOGRAM_FREQUENCY_MAX_HZ],
    ticks: [...AUDIOGRAM_FREQUENCY_TICKS_HZ, 12000, 16000, AUDIOGRAM_FREQUENCY_MAX_HZ],
    octaveTicks: [...AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ, 16000, AUDIOGRAM_FREQUENCY_MAX_HZ],
    interOctaveTicks: [...AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ, 12000],
  }
}

export function audiogramFrequencyAxisTicks(maxFrequencyHz?: number): number[] {
  return audiogramFrequencyAxisConfig(maxFrequencyHz).ticks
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
  const hz = Number(value)
  if (Number.isFinite(hz) && hz >= 10000 && hz % 1000 === 0) {
    return `${hz / 1000}k`
  }
  return formatFrequencyHz(hz)
}
