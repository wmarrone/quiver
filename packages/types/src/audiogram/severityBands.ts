import { z } from 'zod'

/**
 * Canonical audiogram severity bands (dB HL), shared across `@quiver/core-ui`
 * (`AUDIOGRAM_SEVERITY_BANDS`) and Arrow Care unaided-results counseling (QVR-224).
 *
 * Uses `y1` / `y2` bounds matching the audiogram plot coordinate axis.
 * Clinical SME sign-off for patient-facing labels and 4F-PTA edge rules is tracked under FLO224-7.
 */
export const AUDIOGRAM_SEVERITY_BAND_DEFS = [
  { y1: -10, y2: 15, label: 'Normal' },
  { y1: 16, y2: 25, label: 'Slight' },
  { y1: 26, y2: 40, label: 'Mild' },
  { y1: 41, y2: 55, label: 'Moderate' },
  { y1: 56, y2: 70, label: 'Moderately severe' },
  { y1: 71, y2: 90, label: 'Severe' },
  { y1: 91, y2: 120, label: 'Profound' },
] as const

export type AudiogramSeverityBandDef = (typeof AUDIOGRAM_SEVERITY_BAND_DEFS)[number]
export type AudiogramSeverityLabel = AudiogramSeverityBandDef['label']

export const AUDIOGRAM_SEVERITY_LABELS = [
  'Normal',
  'Slight',
  'Mild',
  'Moderate',
  'Moderately severe',
  'Severe',
  'Profound',
] as const satisfies readonly AudiogramSeverityLabel[]

export const audiogramSeverityLabelSchema = z.enum(AUDIOGRAM_SEVERITY_LABELS)

export const FOUR_FREQUENCY_PTA_HZ = [500, 1000, 2000, 4000] as const

/**
 * Classify a 4-frequency pure-tone average (dB HL) onto the canonical severity bands
 * using gapless upper-bound intervals with no rounding (QVR-224 interim rule pending FLO224-7).
 */
export function classifyAudiogramSeverity(ptaDbHl: number): AudiogramSeverityLabel {
  if (!Number.isFinite(ptaDbHl)) {
    throw new RangeError('ptaDbHl must be a finite number')
  }
  if (ptaDbHl <= 15) return 'Normal'
  if (ptaDbHl <= 25) return 'Slight'
  if (ptaDbHl <= 40) return 'Mild'
  if (ptaDbHl <= 55) return 'Moderate'
  if (ptaDbHl <= 70) return 'Moderately severe'
  if (ptaDbHl <= 90) return 'Severe'
  return 'Profound'
}
