import { z } from 'zod'

/** Closed stimulus class stored on an audiogram ear. */
export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'SF', 'OTHER'])

/** Audiogram point ear. This is not the device or measure ear catalog. */
export const audgEarSideSchema = z.enum(['left', 'right', 'binaural', 'unknown'])

export const audgTransducerSchema = z.enum(['headphone', 'insert', 'bone', 'sound_field'])

export const AUDG_TONE_POINT_STATUSES = [
  'Normal',
  'NoResponse',
  'CouldNotTest',
  'DidNotTest',
  'NotMeasurable',
  'Unrecognized',
] as const

export const audgTonePointStatusSchema = z.enum(AUDG_TONE_POINT_STATUSES)

export type AudgTonePointStatus = z.infer<typeof audgTonePointStatusSchema>

/**
 * Matcher for the no-response word, including the existing substring check.
 * A status that already drew an arrow still draws it.
 */
export function isNoResponseStatus(status: string): boolean {
  const normalized = status.replace(/\s+/g, '').toLowerCase()
  return normalized === 'noresponse' || normalized.includes('noresponse')
}

/**
 * One canonicalizer for HIMSA tone points, the private-blob boolean, and
 * parseAudgData. Unknown strings stay on the point as Unrecognized.
 */
export function canonicalizeTonePointStatus(raw: unknown): AudgTonePointStatus {
  if (typeof raw !== 'string') return 'Unrecognized'
  const normalized = raw.replace(/\s+/g, '').toLowerCase()
  if (normalized.length === 0) return 'Unrecognized'
  if (isNoResponseStatus(raw)) return 'NoResponse'
  if (normalized === 'normal') return 'Normal'
  if (normalized === 'couldnottest') return 'CouldNotTest'
  if (normalized === 'didnottest') return 'DidNotTest'
  if (normalized === 'notmeasurable') return 'NotMeasurable'
  return 'Unrecognized'
}

/** True only for Normal and NoResponse. A missing status is not a threshold. */
export function isToneThreshold(status: unknown): boolean {
  const canonical = canonicalizeTonePointStatus(status)
  return canonical === 'Normal' || canonical === 'NoResponse'
}

export function toneThresholdPoints<T extends { status?: unknown; levelDb?: number | null }>(
  points: readonly T[],
): Array<T & { levelDb: number }> {
  const kept: Array<T & { levelDb: number }> = []
  for (const point of points) {
    if (!isToneThreshold(point.status)) continue
    if (point.levelDb == null || !Number.isFinite(point.levelDb)) continue
    kept.push(point as T & { levelDb: number })
  }
  return kept
}

export const audgTonePointV1Schema = z.object({
  frequencyHz: z.number(),
  levelDb: z.number().optional(),
  status: z.preprocess(canonicalizeTonePointStatus, audgTonePointStatusSchema),
  masked: z.boolean(),
  maskingLevelDb: z.number().optional(),
})

export const audgEarV1Schema = z.object({
  earSide: audgEarSideSchema,
  stimulusOutput: audgStimulusOutputSchema.optional(),
  transducer: audgTransducerSchema.optional(),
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
  earSide: audgEarSideSchema,
  stimulusOutput: audgStimulusOutputSchema.optional(),
  transducer: audgTransducerSchema.optional(),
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
export type AudgStimulusOutput = z.infer<typeof audgStimulusOutputSchema>
export type AudgEarSide = z.infer<typeof audgEarSideSchema>
export type AudgTransducer = z.infer<typeof audgTransducerSchema>

/**
 * Bullseye and ASI air-conduction scoring. True only for literal AC on a
 * left or right ear. A missing stimulus is not air conduction.
 */
export function isAcScoringEar(ear: {
  stimulusOutput?: string | null
  earSide?: string | null
}): ear is { stimulusOutput: 'AC'; earSide: 'left' | 'right' } {
  return ear.stimulusOutput === 'AC' && (ear.earSide === 'left' || ear.earSide === 'right')
}
