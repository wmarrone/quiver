/**
 * ANSI S3.5-1997 (R2007) Table 3 — one-third-octave band SII procedure constants.
 * Transcribed from the standard (Google/MATLAB reference implementations).
 * Hearing loss enters as X' = X + T', with T' in dB HL. This table has no RETSPL.
 * SME must verify speech, internal-noise, and importance against licensed ANSI-SII-2007.pdf.
 */

import type { SiiBandTable } from './asiBandConfig'

/** One-third-octave center frequencies (Hz), 18 bands 160–8000. */
export const SII_THIRD_OCTAVE_FREQUENCIES = [
  160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300,
  8000,
] as const

export type SiiThirdOctaveFrequency = (typeof SII_THIRD_OCTAVE_FREQUENCIES)[number]

/** Band importance I_i (average speech), Table 3 — sums to 1.0. */
const SII_THIRD_OCTAVE_IMPORTANCE = [
  0.0083, 0.0095, 0.015, 0.0289, 0.044, 0.0578, 0.0653, 0.0711, 0.0818, 0.0844, 0.0882, 0.0898,
  0.0868, 0.0844, 0.0771, 0.0527, 0.0364, 0.0185,
] as const

/** Speech spectrum at normal vocal effort E_i (dB SPL), Table 3. SME-verify. */
const SII_THIRD_OCTAVE_SPEECH_NORMAL = [
  32.41, 34.48, 34.75, 33.98, 34.59, 34.27, 32.06, 28.3, 25.01, 23.0, 20.15, 17.32, 13.18, 11.55,
  9.33, 5.31, 2.59, 1.13,
] as const

/** Reference internal noise X_i (dB SPL), Table 3. SME-verify. */
const SII_THIRD_OCTAVE_INTERNAL_NOISE = [
  0.6, -1.7, -3.9, -6.1, -8.2, -9.7, -10.8, -11.9, -12.5, -13.5, -15.4, -17.7, -21.2, -24.2, -25.9,
  -23.6, -15.8, -7.1,
] as const

/** Lower / upper band limits (Hz), Table 3. */
const SII_THIRD_OCTAVE_LOWER = [
  141, 181, 221, 281, 351, 441, 551, 701, 881, 1101, 1401, 1801, 2201, 2801, 3501, 4401, 5601, 7101,
] as const

const SII_THIRD_OCTAVE_UPPER = [
  179, 219, 279, 349, 439, 549, 699, 879, 1099, 1399, 1799, 2199, 2799, 3499, 4399, 5599, 7099,
  8909,
] as const

const EXPECTED_BAND_COUNT = SII_THIRD_OCTAVE_FREQUENCIES.length

/** Rejects a band table whose columns disagree or whose importance does not sum to 1. */
export function assertThirdOctaveColumnShape(params: {
  bandCount: number
  columnLengths: readonly number[]
  importanceSum: number
}): void {
  for (const length of params.columnLengths) {
    if (length !== params.bandCount) {
      throw new Error(`Third-octave table array length ${length} !== ${params.bandCount}`)
    }
  }
  if (Math.abs(params.importanceSum - 1) > 1e-6) {
    throw new Error(`Third-octave importance sum ${params.importanceSum} !== 1`)
  }
}

assertThirdOctaveColumnShape({
  bandCount: EXPECTED_BAND_COUNT,
  columnLengths: [
    SII_THIRD_OCTAVE_IMPORTANCE.length,
    SII_THIRD_OCTAVE_SPEECH_NORMAL.length,
    SII_THIRD_OCTAVE_INTERNAL_NOISE.length,
    SII_THIRD_OCTAVE_LOWER.length,
    SII_THIRD_OCTAVE_UPPER.length,
  ],
  importanceSum: SII_THIRD_OCTAVE_IMPORTANCE.reduce((sum, value) => sum + value, 0),
})

export const SII_THIRD_OCTAVE_BAND_TABLE: SiiBandTable = {
  procedure: 'one-third-octave-full',
  frequenciesHz: SII_THIRD_OCTAVE_FREQUENCIES,
  importance: SII_THIRD_OCTAVE_IMPORTANCE,
  speechNormalSpl: SII_THIRD_OCTAVE_SPEECH_NORMAL,
  internalNoiseSpl: SII_THIRD_OCTAVE_INTERNAL_NOISE,
  lowerLimitHz: SII_THIRD_OCTAVE_LOWER,
  upperLimitHz: SII_THIRD_OCTAVE_UPPER,
}
