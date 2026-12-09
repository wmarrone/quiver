import { z } from 'zod'

/** Closed stimulus class stored on an audiogram ear. */
export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'SF', 'OTHER'])

/** Audiogram point ear. This is not the device or measure ear catalog. */
export const audgEarSideSchema = z.enum(['left', 'right', 'binaural', 'unknown'])

export const audgTransducerSchema = z.enum(['headphone', 'insert', 'bone', 'sound_field'])

export const AUDG_TONE_POINT_STATUSES = [
  'Normal',
  'AlwaysResponse',
  'NoResponse',
  'CouldNotTest',
  'DidNotTest',
  'NotMeasurable',
  'Unrecognized',
] as const

export const audgTonePointStatusSchema = z.enum(AUDG_TONE_POINT_STATUSES)

export type AudgTonePointStatus = z.infer<typeof audgTonePointStatusSchema>

/**
 * Arrow matcher. Exact `noresponse`, or any longer string that contains it.
 * Scoring uses {@link canonicalizeTonePointStatus}, which accepts only the
 * exact word.
 */
export function isNoResponseStatus(status: string): boolean {
  const normalized = status.replace(/\s+/g, '').toLowerCase()
  return normalized === 'noresponse' || normalized.includes('noresponse')
}

/**
 * One canonicalizer for HIMSA tone points, the private-blob boolean, and
 * parseAudgData. Unknown strings stay on the point as Unrecognized.
 * `NoResponse` is an exact match after whitespace is stripped. A longer
 * string that only contains that word is Unrecognized.
 */
export function canonicalizeTonePointStatus(raw: unknown): AudgTonePointStatus {
  if (typeof raw !== 'string') return 'Unrecognized'
  const normalized = raw.replace(/\s+/g, '').toLowerCase()
  if (normalized.length === 0) return 'Unrecognized'
  if (normalized === 'noresponse') return 'NoResponse'
  if (normalized === 'normal') return 'Normal'
  if (normalized === 'alwaysresponse') return 'AlwaysResponse'
  if (normalized === 'couldnottest') return 'CouldNotTest'
  if (normalized === 'didnottest') return 'DidNotTest'
  if (normalized === 'notmeasurable') return 'NotMeasurable'
  return 'Unrecognized'
}

/** True only for Normal, AlwaysResponse, and NoResponse. A missing status is not a threshold. */
export function isToneThreshold(status: unknown): boolean {
  const canonical = canonicalizeTonePointStatus(status)
  return canonical === 'Normal' || canonical === 'AlwaysResponse' || canonical === 'NoResponse'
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

/** Scale of a tone point's raw `levelDb`. Absent on a row this slice has not rewritten. */
export const audgLevelUnitSchema = z.enum(['hl', 'spl', 'unknown'])

/** Format 502 nested AdditionalMaskingPoint carried on a primary tone point. */
export const audgToneAdditionalPointV1Schema = z
  .object({
    levelDb: z.number().optional(),
    maskingLevelDb: z.number().optional(),
    status: z.preprocess(canonicalizeTonePointStatus, audgTonePointStatusSchema),
  })
  .superRefine((point, ctx) => {
    if (!isToneThreshold(point.status)) return
    if (typeof point.levelDb === 'number' && Number.isFinite(point.levelDb)) return
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['levelDb'],
      message: 'A Normal, AlwaysResponse, or NoResponse additional point requires levelDb',
    })
  })

/**
 * `levelDb` may be omitted on a non-threshold point. A Normal or NoResponse
 * point still requires a finite level. The schema does not invent one.
 * `levelUnit` is optional so a stored row this slice has not rewritten still parses.
 */
export const audgTonePointV1Schema = z
  .object({
    frequencyHz: z.number(),
    levelDb: z.number().optional(),
    levelUnit: audgLevelUnitSchema.optional(),
    status: z.preprocess(canonicalizeTonePointStatus, audgTonePointStatusSchema),
    masked: z.boolean(),
    maskingLevelDb: z.number().optional(),
    additionalMaskingPoint: audgToneAdditionalPointV1Schema.optional(),
  })
  .superRefine((point, ctx) => {
    if (!isToneThreshold(point.status)) return
    if (typeof point.levelDb === 'number' && Number.isFinite(point.levelDb)) return
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['levelDb'],
      message: 'A Normal, AlwaysResponse, or NoResponse point requires levelDb',
    })
  })

/** Where the patient heard a Weber tone. This is not the Weber ear. */
export const audgWeberLateralizationSchema = z.enum(['left', 'right', 'midline', 'unknown'])

export const audgWeberPointV1Schema = z.object({
  frequencyHz: z.number(),
  lateralization: audgWeberLateralizationSchema,
})

/**
 * Weber is one binaural collection. Lateralization lives on each point so a
 * point cannot be stored as a left or right ear.
 */
export const audgWeberV1Schema = z.object({
  earSide: z.literal('binaural'),
  transducer: audgTransducerSchema.optional(),
  points: z.array(audgWeberPointV1Schema),
})

/** AdditionalMasking is a sibling of tone-point masking, not a replacement. */
export const audgAdditionalMaskingPointV1Schema = z.object({
  frequencyHz: z.number(),
  maskingLevelDb: z.number(),
  earSide: audgEarSideSchema.optional(),
  stimulusOutput: audgStimulusOutputSchema.optional(),
  transducer: audgTransducerSchema.optional(),
})

export const audgEarV1Schema = z.object({
  earSide: audgEarSideSchema,
  stimulusOutput: audgStimulusOutputSchema.optional(),
  transducer: audgTransducerSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  tonePoints: z.array(audgTonePointV1Schema),
})

/** Format 502 nested AdditionalMaskingPoint carried on a speech point. */
export const audgSpeechAdditionalPointV1Schema = z.object({
  stimulusLevelDb: z.number().optional(),
  maskingLevelDb: z.number().optional(),
  status: z.string().optional(),
})

export const audgSpeechPointV1Schema = z.object({
  stimulusLevelDb: z.number().optional(),
  scorePercent: z.number().optional(),
  status: z.string().optional(),
  maskingLevelDb: z.number().optional(),
  additionalMaskingPoint: audgSpeechAdditionalPointV1Schema.optional(),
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
  convertedFromDataStandard: z.string().optional(),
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
  mostComfortableLevel: z.array(audgEarV1Schema).optional(),
  speechMostComfortableLevel: z.array(audgSpeechSectionV1Schema).optional(),
  speechUncomfortableLevel: z.array(audgSpeechSectionV1Schema).optional(),
  ptaAverages: z
    .object({
      left: z.array(z.number()).optional(),
      right: z.array(z.number()).optional(),
    })
    .optional(),
  weber: audgWeberV1Schema.optional(),
  additionalMasking: z.array(audgAdditionalMaskingPointV1Schema).optional(),
})

export type AudgDataV1 = z.infer<typeof audgDataV1Schema>
export type AudgEarV1 = z.infer<typeof audgEarV1Schema>
export type AudgTonePointV1 = z.infer<typeof audgTonePointV1Schema>
export type AudgToneAdditionalPointV1 = z.infer<typeof audgToneAdditionalPointV1Schema>
export type AudgSpeechAdditionalPointV1 = z.infer<typeof audgSpeechAdditionalPointV1Schema>
export type AudgStimulusOutput = z.infer<typeof audgStimulusOutputSchema>
export type AudgEarSide = z.infer<typeof audgEarSideSchema>
export type AudgTransducer = z.infer<typeof audgTransducerSchema>
export type AudgLevelUnit = z.infer<typeof audgLevelUnitSchema>
export type AudgWeberV1 = z.infer<typeof audgWeberV1Schema>
export type AudgWeberLateralization = z.infer<typeof audgWeberLateralizationSchema>
export type AudgAdditionalMaskingPointV1 = z.infer<typeof audgAdditionalMaskingPointV1Schema>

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

/** True when HA condition indicates aided thresholds (not unaided). */
export function isAidedHearingInstrumentCondition(condition: unknown): boolean {
  if (typeof condition !== 'string') return false
  const normalized = condition
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '')
  if (normalized.length === 0) return false
  if (normalized.includes('UNAIDED')) return false
  return normalized.includes('AIDED')
}

const UNSUPPORTED_SPEECH_SIGNAL_OUTPUT = /^(unknown|nosignaloutput)$/i

/**
 * True when a raw HIMSA StimulusSignalOutput token denotes an unsupported
 * placeholder speech slot (`Unknown` or `NoSignalOutput`).
 */
export function isUnsupportedSpeechSignalOutput(raw: unknown): boolean {
  return typeof raw === 'string' && UNSUPPORTED_SPEECH_SIGNAL_OUTPUT.test(raw.trim())
}

/**
 * Hearing level for a chart Y or a scoring map.
 * Absent and `hl` use the raw `levelDb`. `spl` and `unknown` are withheld.
 * Callers keep using this one function.
 */
export function hearingLevelDb(point: {
  levelDb?: number | null
  levelUnit?: AudgLevelUnit | null
}): number | null {
  if (point.levelDb == null) return null
  const unit = point.levelUnit ?? undefined
  switch (unit) {
    case undefined:
    case 'hl':
      return Number.isFinite(point.levelDb) ? point.levelDb : null
    case 'spl':
    case 'unknown':
      return null
    default: {
      const _exhaustive: never = unit
      void _exhaustive
      return null
    }
  }
}
