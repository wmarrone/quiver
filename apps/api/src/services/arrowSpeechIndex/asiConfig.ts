import type { SiiBandTable } from './asiBandConfig'

/**
 * ANSI S3.5-2007 octave-band SII procedure constants (Table 4).
 * Coefficients transcribed from the standard; SME should verify against licensed ANSI-SII-2007.pdf.
 */

export const SII_OCTAVE_FREQUENCIES = [250, 500, 1000, 2000, 4000, 8000] as const

export type SiiOctaveFrequency = (typeof SII_OCTAVE_FREQUENCIES)[number]

/** Band importance function I_i (average speech). */
export const SII_OCTAVE_BAND_IMPORTANCE: Record<SiiOctaveFrequency, number> = {
  250: 0.0617,
  500: 0.1671,
  1000: 0.2373,
  2000: 0.2648,
  4000: 0.2142,
  8000: 0.0549,
}

/** Standard speech spectrum at normal vocal effort E_i (dB SPL), Table 4. */
export const SII_OCTAVE_SPEECH_NORMAL: Record<SiiOctaveFrequency, number> = {
  250: 34.75,
  500: 34.27,
  1000: 25.01,
  2000: 17.32,
  4000: 9.33,
  8000: 1.13,
}

/** Reference internal noise spectrum X_i (dB SPL), Table 4. */
export const SII_OCTAVE_INTERNAL_NOISE: Record<SiiOctaveFrequency, number> = {
  250: -3.9,
  500: -9.7,
  1000: -12.5,
  2000: -17.7,
  4000: -25.9,
  8000: -7.1,
}

/**
 * Reference equivalent threshold sound pressure level (RETSPL) for converting
 * audiometric dB HL thresholds to equivalent SPL hearing thresholds.
 */
export const SII_RETSPL_DB: Record<SiiOctaveFrequency, number> = {
  250: 25.5,
  500: 13.5,
  1000: 8.5,
  2000: 9.0,
  4000: 9.5,
  8000: 9.5,
}

export const SII_OCTAVE_BAND_TABLE: SiiBandTable = {
  procedure: 'octave-shortcut',
  frequenciesHz: SII_OCTAVE_FREQUENCIES,
  importance: SII_OCTAVE_FREQUENCIES.map((f) => SII_OCTAVE_BAND_IMPORTANCE[f]),
  speechNormalSpl: SII_OCTAVE_FREQUENCIES.map((f) => SII_OCTAVE_SPEECH_NORMAL[f]),
  internalNoiseSpl: SII_OCTAVE_FREQUENCIES.map((f) => SII_OCTAVE_INTERNAL_NOISE[f]),
  retsplDb: SII_OCTAVE_FREQUENCIES.map((f) => SII_RETSPL_DB[f]),
}

/** Default noise spectrum when no noise is present (ANSI S3.5 §4.2). */
export const SII_DEFAULT_NOISE_DB_SPL = -50

export const ASI_INPUT_LEVEL_DB_SPL = 65

export type AsiConditionKey = 'unaided' | 'aidedToTarget' | 'actualAided'

export const ASI_CONDITION_LABELS: Record<AsiConditionKey, string> = {
  unaided: 'Unaided',
  aidedToTarget: 'Aided to NAL target',
  actualAided: 'Actual aided',
}

export function hlToEquivalentThresholdSpl(
  thresholdHlDb: number,
  frequencyHz: SiiOctaveFrequency,
): number {
  return thresholdHlDb + SII_RETSPL_DB[frequencyHz]
}

export function enforceRangeZeroOne(value: number): number {
  if (value < 0) return 0
  if (value > 1) return 1
  return value
}
