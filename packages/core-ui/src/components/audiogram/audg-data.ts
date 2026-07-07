import { z } from 'zod'

export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'OTHER'])

const audgTonePointV1Schema = z.object({
  frequencyHz: z.number(),
  levelDb: z.number(),
  status: z.string(),
  masked: z.boolean(),
  maskingLevelDb: z.number().optional(),
})

export const audgEarV1Schema = z.object({
  earSide: z.enum(['left', 'right', 'unknown']),
  stimulusOutput: audgStimulusOutputSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  tonePoints: z.array(audgTonePointV1Schema),
})

export const audgSpeechPointV1Schema = z.object({
  stimulusLevelDb: z.number().optional(),
  scorePercent: z.number().optional(),
  status: z.string().optional(),
})

export const audgSpeechSectionV1Schema = z.object({
  earSide: z.enum(['left', 'right', 'unknown']),
  stimulusOutput: audgStimulusOutputSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  points: z.array(audgSpeechPointV1Schema),
})

export const audgDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  projectionSource: z.enum(['himsa', 'private_blob']).optional(),
  audiometer: z
    .object({
      makeModel: z.string().optional(),
      serialNumber: z.string().optional(),
      lastCalibration: z.string().optional(),
    })
    .optional(),
  ears: z.array(audgEarV1Schema),
  speechDiscrimination: z.array(audgSpeechSectionV1Schema).optional(),
  speechReception: z.array(audgSpeechSectionV1Schema).optional(),
  uncomfortableLevel: z.array(audgEarV1Schema).optional(),
  ptaAverages: z
    .object({
      left: z.array(z.number()).optional(),
      right: z.array(z.number()).optional(),
    })
    .optional(),
})

export type AudgDataV1 = z.infer<typeof audgDataV1Schema>
export type AudgEarV1 = z.infer<typeof audgEarV1Schema>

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
  | 'unknown_circle'
  | 'unknown_cross'
  | 'unknown_square'

export type AudiogramChartPoint = {
  frequencyHz: number
  levelDb: number
  status: string
  masked: boolean
  symbolKind: AudiogramSymbolKind
  noResponse: boolean
}

export type AudiogramChartSeries = {
  key: string
  label: string
  earSide: 'left' | 'right' | 'unknown'
  stimulusOutput?: AudgEarV1['stimulusOutput']
  color: string
  points: AudiogramChartPoint[]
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

/** Clamp speech-overlay dB HL to the audiogram plot range (SPL→HL can fall below −10). */
export function clampAudiogramDbHl(levelDbHl: number): number {
  return Math.max(AUDIOGRAM_DB_HL_DOMAIN[0], Math.min(AUDIOGRAM_DB_HL_DOMAIN[1], levelDbHl))
}

export const AUDIOGRAM_EAR_COLORS = {
  left: '#0000FF',
  right: '#FF0000',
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

export function parseAudgData(data: unknown): AudgDataV1 | null {
  const result = audgDataV1Schema.safeParse(data)
  return result.success ? result.data : null
}

export function hasPlottableAudiogram(data: unknown): boolean {
  const audg = parseAudgData(data)
  if (audg == null) return false
  return audg.ears.some((ear) =>
    ear.tonePoints.some(
      (p) => Number.isFinite(p.frequencyHz) && Number.isFinite(p.levelDb) && p.frequencyHz > 0,
    ),
  )
}

export function isNoResponseStatus(status: string): boolean {
  const normalized = status.replace(/\s+/g, '').toLowerCase()
  return normalized === 'noresponse' || normalized.includes('noresponse')
}

export function resolvePointSymbol(params: {
  earSide: AudgEarV1['earSide']
  stimulusOutput?: AudgEarV1['stimulusOutput']
  masked: boolean
  unknownEarHint?: 'left' | 'right'
}): AudiogramSymbolKind {
  const conduction = params.stimulusOutput === 'BC' ? 'BC' : 'AC'
  const ear =
    params.earSide === 'unknown'
      ? params.unknownEarHint === 'left'
        ? 'left'
        : params.unknownEarHint === 'right'
          ? 'right'
          : 'unknown'
      : params.earSide

  if (params.earSide === 'unknown') {
    if (params.masked) return 'unknown_square'
    if (params.unknownEarHint === 'right') return 'unknown_circle'
    if (params.unknownEarHint === 'left') return 'unknown_cross'
    return 'unknown_circle'
  }

  if (conduction === 'BC') {
    if (ear === 'right') {
      return params.masked ? 'bc_right_bracket_masked' : 'bc_right_bracket'
    }
    return params.masked ? 'bc_left_bracket_masked' : 'bc_left_bracket'
  }

  if (ear === 'right') {
    return params.masked ? 'ac_right_triangle' : 'ac_right_circle'
  }
  return params.masked ? 'ac_left_square' : 'ac_left_cross'
}

export function earDisplayLabel(
  earSide: AudgEarV1['earSide'],
  index: number,
  stimulusOutput?: AudgEarV1['stimulusOutput'],
): string {
  const earName = earSide === 'left' ? 'Left' : earSide === 'right' ? 'Right' : `Ear ${index + 1}`
  if (stimulusOutput == null) return earName
  return `${earName} ${stimulusOutput}`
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

export function toChartSeries(audg: AudgDataV1): AudiogramChartSeries[] {
  let unknownIndex = 0
  const results: AudiogramChartSeries[] = []
  for (const [index, ear] of audg.ears.entries()) {
    const rawPoints = ear.tonePoints
      .filter(
        (p) => Number.isFinite(p.frequencyHz) && Number.isFinite(p.levelDb) && p.frequencyHz > 0,
      )
      .sort((a, b) => a.frequencyHz - b.frequencyHz)
    if (rawPoints.length === 0) continue

    const earIndex = ear.earSide === 'unknown' ? unknownIndex++ : index
    const hint = ear.earSide === 'unknown' ? unknownEarHint(earIndex) : undefined
    const points: AudiogramChartPoint[] = rawPoints.map((p) => ({
      frequencyHz: p.frequencyHz,
      levelDb: p.levelDb,
      status: p.status,
      masked: p.masked,
      noResponse: isNoResponseStatus(p.status),
      symbolKind: resolvePointSymbol({
        earSide: ear.earSide,
        stimulusOutput: ear.stimulusOutput,
        masked: p.masked,
        unknownEarHint: hint,
      }),
    }))

    const key = `${ear.earSide}-${ear.stimulusOutput ?? 'na'}-${index}`
    results.push({
      key,
      label: earDisplayLabel(ear.earSide, earIndex, ear.stimulusOutput),
      earSide: ear.earSide,
      stimulusOutput: ear.stimulusOutput,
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
