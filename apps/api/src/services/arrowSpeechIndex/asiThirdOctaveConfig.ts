/**
 * ANSI S3.5-2007 Table 3 — one-third-octave band SII procedure constants.
 * Coefficients transcribed from the standard; SME must verify against licensed ANSI-SII-2007.pdf.
 */

import type { SiiBandTable } from './asiBandConfig'

/** One-third-octave center frequencies (Hz), 18 bands 160–8000. */
export const SII_THIRD_OCTAVE_FREQUENCIES = [
  160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300,
  8000,
] as const

export type SiiThirdOctaveFrequency = (typeof SII_THIRD_OCTAVE_FREQUENCIES)[number]

/** Band importance I_i (average speech), Table 3. */
const SII_THIRD_OCTAVE_IMPORTANCE = [
  0.0103, 0.026, 0.041, 0.0575, 0.0789, 0.1011, 0.121, 0.1148, 0.0924, 0.0613, 0.0463, 0.0463,
  0.0459, 0.0577, 0.0813, 0.0477, 0.026, 0.0178,
] as const

/** Speech spectrum at normal vocal effort E_i (dB SPL), Table 3. */
const SII_THIRD_OCTAVE_SPEECH_NORMAL = [
  32.45, 34.05, 34.65, 34.35, 33.05, 31.65, 29.05, 27.25, 25.65, 23.05, 20.65, 17.35, 14.25, 10.05,
  6.05, 2.65, 0.05, -3.55,
] as const

/** Reference internal noise X_i (dB SPL), Table 3. */
const SII_THIRD_OCTAVE_INTERNAL_NOISE = [
  -8.9, -10.7, -12.5, -14.3, -16.1, -17.9, -19.7, -21.5, -23.3, -25.1, -26.9, -28.7, -30.5, -32.3,
  -34.1, -35.9, -37.7, -39.5,
] as const

/** RETSPL for audiometric HL → equivalent SPL threshold (dB), Table 3 / ISO 389. */
const SII_THIRD_OCTAVE_RETSPL = [
  31.5, 20.0, 13.5, 10.5, 8.5, 7.5, 6.5, 5.5, 5.5, 4.5, 4.0, 4.0, 3.5, 3.5, 3.5, 3.5, 3.5, 3.5,
] as const

/** Self-speech masking bandwidth adjustment Delta_i (dB), Table 3. */
const SII_THIRD_OCTAVE_DELTA = [
  1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4,
] as const

/** Lower / upper band limits (Hz), Table 3. */
const SII_THIRD_OCTAVE_LOWER = [
  141, 181, 221, 281, 351, 441, 551, 701, 881, 1101, 1401, 1801, 2201, 2801, 3501, 4401, 5601, 7101,
] as const

const SII_THIRD_OCTAVE_UPPER = [
  179, 219, 279, 349, 439, 549, 699, 879, 1099, 1399, 1799, 2199, 2799, 3499, 4399, 5599, 7099,
  8909,
] as const

/** Upward spread of masking slope (dB per band step), ANSI S3.5-2007 §4.2. */
export const SII_UPWARD_SPREAD_SLOPE_DB = 25

export const SII_THIRD_OCTAVE_BAND_TABLE: SiiBandTable = {
  procedure: 'one-third-octave-full',
  frequenciesHz: SII_THIRD_OCTAVE_FREQUENCIES,
  importance: SII_THIRD_OCTAVE_IMPORTANCE,
  speechNormalSpl: SII_THIRD_OCTAVE_SPEECH_NORMAL,
  internalNoiseSpl: SII_THIRD_OCTAVE_INTERNAL_NOISE,
  retsplDb: SII_THIRD_OCTAVE_RETSPL,
  deltaDb: SII_THIRD_OCTAVE_DELTA,
  lowerLimitHz: SII_THIRD_OCTAVE_LOWER,
  upperLimitHz: SII_THIRD_OCTAVE_UPPER,
}
