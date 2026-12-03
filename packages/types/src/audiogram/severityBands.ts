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

export const AUDIOGRAM_SEVERITY_LABELS: readonly [
  AudiogramSeverityLabel,
  ...AudiogramSeverityLabel[],
] = [
  AUDIOGRAM_SEVERITY_BAND_DEFS[0].label,
  ...AUDIOGRAM_SEVERITY_BAND_DEFS.slice(1).map((band) => band.label),
]

export const audiogramSeverityLabelSchema = z.enum(AUDIOGRAM_SEVERITY_LABELS)

export const FOUR_FREQUENCY_PTA_HZ = [500, 1000, 2000, 4000] as const

/**
 * Classify a 4-frequency pure-tone average (dB HL) onto the canonical severity bands
 * using gapless upper-bound (`y2`) intervals from `AUDIOGRAM_SEVERITY_BAND_DEFS` with no
 * rounding (QVR-224 interim rule pending FLO224-7).
 */
export function classifyAudiogramSeverity(ptaDbHl: number): AudiogramSeverityLabel {
  if (!Number.isFinite(ptaDbHl)) {
    throw new RangeError('ptaDbHl must be a finite number')
  }
  for (const band of AUDIOGRAM_SEVERITY_BAND_DEFS) {
    if (ptaDbHl <= band.y2) return band.label
  }
  return AUDIOGRAM_SEVERITY_BAND_DEFS[AUDIOGRAM_SEVERITY_BAND_DEFS.length - 1]!.label
}
