import { z } from 'zod'

export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'OTHER'])

export const audgEarV1Schema = z.object({
  earSide: z.enum(['left', 'right', 'unknown']),
  stimulusOutput: audgStimulusOutputSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  tonePoints: z.array(
    z.object({
      frequencyHz: z.number(),
      levelDb: z.number(),
      status: z.string(),
      masked: z.boolean(),
    }),
  ),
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
})

export type AudgDataV1 = z.infer<typeof audgDataV1Schema>
export type AudgEarV1 = z.infer<typeof audgEarV1Schema>

export type AudiogramChartPoint = {
  frequencyHz: number
  levelDb: number
  status: string
  masked: boolean
}

export type AudiogramChartSeries = {
  key: string
  label: string
  earSide: 'left' | 'right' | 'unknown'
  color: string
  /** Left = circle (O); right = cross (X); extra unknown = square. */
  symbol: 'circle' | 'cross' | 'square'
  points: AudiogramChartPoint[]
}

/**
 * Standard audiogram frequency axis (pitch), low → high left → right.
 * Logarithmic spacing by octave; 125 Hz (bass) through 8000 Hz (treble).
 */
export const AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ = [125, 250, 500, 1000, 2000, 4000, 8000] as const

/** Commonly tested inter-octave frequencies (between 2–4 kHz and 4–8 kHz). */
export const AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ = [3000, 6000] as const

/** All labeled/grid frequencies on the horizontal axis (octaves + inter-octave). */
export const AUDIOGRAM_FREQUENCY_TICKS_HZ = [
  125, 250, 500, 1000, 2000, 3000, 4000, 6000, 8000,
] as const

/** Log-scale domain: 125 Hz (left) to 8000 Hz (right). */
export const AUDIOGRAM_FREQUENCY_DOMAIN: [number, number] = [125, 8000]

/**
 * Intensity (loudness) axis in dB HL, inverted: −10 at top (faintest) through
 * 120 at bottom (loudest). Higher marks = better hearing.
 */
export const AUDIOGRAM_DB_HL_TICKS = [
  -10, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
] as const

/** Linear domain for Recharts `YAxis` with `reversed` (−10 at top, 120 at bottom). */
export const AUDIOGRAM_DB_HL_DOMAIN: [number, number] = [-10, 120]

/** ANSI-style ear colors: left blue, right red. */
export const AUDIOGRAM_EAR_COLORS = {
  left: '#0000FF',
  right: '#FF0000',
} as const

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

export function earDisplayLabel(
  earSide: AudgEarV1['earSide'],
  index: number,
  stimulusOutput?: AudgEarV1['stimulusOutput'],
): string {
  const earName = earSide === 'left' ? 'Left' : earSide === 'right' ? 'Right' : `Ear ${index + 1}`
  if (stimulusOutput == null) return earName
  return `${earName} ${stimulusOutput}`
}

function seriesSymbol(
  earSide: AudgEarV1['earSide'],
  unknownIndex: number,
): AudiogramChartSeries['symbol'] {
  if (earSide === 'left') return 'circle'
  if (earSide === 'right') return 'cross'
  if (unknownIndex === 0) return 'circle'
  if (unknownIndex === 1) return 'cross'
  return 'square'
}

function seriesColor(earSide: AudgEarV1['earSide'], unknownIndex: number): string {
  if (earSide === 'left') return AUDIOGRAM_EAR_COLORS.left
  if (earSide === 'right') return AUDIOGRAM_EAR_COLORS.right
  if (unknownIndex === 0) return AUDIOGRAM_EAR_COLORS.left
  if (unknownIndex === 1) return AUDIOGRAM_EAR_COLORS.right
  return '#333333'
}

export function toChartSeries(audg: AudgDataV1): AudiogramChartSeries[] {
  let unknownIndex = 0
  return audg.ears
    .map((ear, index) => {
      const points = ear.tonePoints
        .filter(
          (p) => Number.isFinite(p.frequencyHz) && Number.isFinite(p.levelDb) && p.frequencyHz > 0,
        )
        .sort((a, b) => a.frequencyHz - b.frequencyHz)
      if (points.length === 0) return null

      const earIndex = ear.earSide === 'unknown' ? unknownIndex++ : index
      const key = `${ear.earSide}-${ear.stimulusOutput ?? 'na'}-${index}`
      return {
        key,
        label: earDisplayLabel(ear.earSide, earIndex, ear.stimulusOutput),
        earSide: ear.earSide,
        color: seriesColor(ear.earSide, earIndex),
        symbol: seriesSymbol(ear.earSide, earIndex),
        points,
      }
    })
    .filter((s): s is AudiogramChartSeries => s != null)
}

/** Full standard frequency grid for the axis (not limited to plotted points). */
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

/** Axis tick labels use full Hz values as on clinical audiogram paper. */
export function formatFrequencyHz(hz: number): string {
  return String(hz)
}
