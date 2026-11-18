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

/** Scale of a tone point's raw `levelDb`. Absent on a row this slice has not rewritten. */
export const audgLevelUnitSchema = z.enum(['hl', 'spl', 'unknown'])

export const AUDG_CONVERSION_SOURCES = ['device', 'ansi_s3_6', 'iso_389_7'] as const
export const audgConversionSourceSchema = z.enum(AUDG_CONVERSION_SOURCES)
export type AudgConversionSource = z.infer<typeof audgConversionSourceSchema>

export const AUDG_CONVERSION_EDITIONS = ['ansi_s3_6_2025', 'iso_389_7_2019'] as const
export const audgConversionEditionSchema = z.enum(AUDG_CONVERSION_EDITIONS)
export type AudgConversionEdition = z.infer<typeof audgConversionEditionSchema>

export const AUDG_CONVERSION_WITHHELD_REASONS = [
  'bone',
  'missing_transducer',
  'missing_frequency',
  'missing_earphone_model',
  'missing_edition',
  'stimulus_not_convertible',
  'sf_transducer_mismatch',
  'table_unavailable',
] as const
export const audgConversionWithheldReasonSchema = z.enum(AUDG_CONVERSION_WITHHELD_REASONS)
export type AudgConversionWithheldReason = z.infer<typeof audgConversionWithheldReasonSchema>

export const AUDG_BOUNDED_TOKEN_PATTERN = /^[a-z0-9_.-]{1,64}$/
export const audgBoundedTokenSchema = z.string().regex(AUDG_BOUNDED_TOKEN_PATTERN)

const finiteNumberSchema = z.number().refine(Number.isFinite, {
  message: 'Expected a finite number',
})

export const audgToneConversionSchema = z.discriminatedUnion('source', [
  z
    .object({
      source: z.literal('ansi_s3_6'),
      edition: z.literal('ansi_s3_6_2025'),
      tableId: audgBoundedTokenSchema,
      tableVersion: audgBoundedTokenSchema,
      lookup: z
        .object({
          frequencyHz: finiteNumberSchema,
          transducer: z.enum(['headphone', 'insert']),
          earphoneModel: audgBoundedTokenSchema.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      source: z.literal('iso_389_7'),
      edition: z.literal('iso_389_7_2019'),
      tableId: audgBoundedTokenSchema,
      tableVersion: audgBoundedTokenSchema,
      lookup: z
        .object({
          frequencyHz: finiteNumberSchema,
          transducer: z.literal('sound_field'),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      source: z.literal('device'),
      lookup: z
        .object({
          frequencyHz: finiteNumberSchema,
          transducer: audgTransducerSchema,
        })
        .strict(),
    })
    .strict(),
])

export type AudgToneConversion = z.infer<typeof audgToneConversionSchema>

export const audgConversionWithheldSchema = z
  .object({
    reason: audgConversionWithheldReasonSchema,
  })
  .strict()

export type AudgConversionWithheld = z.infer<typeof audgConversionWithheldSchema>

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value != null && !Array.isArray(value)
}

/**
 * Point-level read sanitizer for the conversion pair rule:
 * `hearingLevelDbConverted` and `conversion` appear together on `spl` points only,
 * and `conversionWithheld` is exclusive with them. One corrupted point drops its
 * conversion keys rather than rejecting the whole audiogram document.
 */
export function sanitizeAudgTonePointConversion(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw
  const next: Record<string, unknown> = { ...raw }
  if (next.levelUnit !== 'spl') {
    delete next.hearingLevelDbConverted
    delete next.conversion
    delete next.conversionWithheld
    return next
  }

  const hasValidNumber =
    typeof next.hearingLevelDbConverted === 'number' &&
    Number.isFinite(next.hearingLevelDbConverted)
  const parsedConversion = audgToneConversionSchema.safeParse(next.conversion)
  const hasWithheldKey = next.conversionWithheld !== undefined
  const parsedWithheld = audgConversionWithheldSchema.safeParse(next.conversionWithheld)

  if (hasValidNumber && parsedConversion.success && !hasWithheldKey) {
    next.conversion = parsedConversion.data
    delete next.conversionWithheld
    return next
  }

  delete next.hearingLevelDbConverted
  delete next.conversion
  if (parsedWithheld.success && !hasValidNumber && next.conversion === undefined) {
    next.conversionWithheld = parsedWithheld.data
  } else {
    delete next.conversionWithheld
  }
  return next
}

const audgTonePointObjectSchema = z
  .object({
    frequencyHz: z.number(),
    levelDb: z.number().optional(),
    levelUnit: audgLevelUnitSchema.optional(),
    earphoneModel: audgBoundedTokenSchema.optional(),
    hearingLevelDbConverted: finiteNumberSchema.optional(),
    conversion: audgToneConversionSchema.optional(),
    conversionWithheld: audgConversionWithheldSchema.optional(),
    status: z.preprocess(canonicalizeTonePointStatus, audgTonePointStatusSchema),
    masked: z.boolean(),
    maskingLevelDb: z.number().optional(),
  })
  .superRefine((point, ctx) => {
    if (point.status === 'Normal' || point.status === 'NoResponse') {
      if (typeof point.levelDb !== 'number' || !Number.isFinite(point.levelDb)) {
        ctx.addIssue({
          code: 'custom',
          path: ['levelDb'],
          message: 'A Normal or NoResponse point requires levelDb',
        })
      }
    }
    const hasConverted = point.hearingLevelDbConverted !== undefined
    const hasConversion = point.conversion !== undefined
    const hasWithheld = point.conversionWithheld !== undefined
    if (hasConverted !== hasConversion) {
      ctx.addIssue({
        code: 'custom',
        path: ['conversion'],
        message: 'hearingLevelDbConverted and conversion must appear together',
      })
    }
    if ((hasConverted || hasConversion || hasWithheld) && point.levelUnit !== 'spl') {
      ctx.addIssue({
        code: 'custom',
        path: ['levelUnit'],
        message: 'Conversion metadata requires levelUnit === "spl"',
      })
    }
    if (hasWithheld && (hasConverted || hasConversion)) {
      ctx.addIssue({
        code: 'custom',
        path: ['conversionWithheld'],
        message: 'conversionWithheld is exclusive with conversion',
      })
    }
  })

/**
 * `levelDb` may be omitted on a non-threshold point. A Normal or NoResponse
 * point still requires a finite level. The schema does not invent one.
 * `levelUnit` is optional so a stored row this slice has not rewritten still parses.
 */
export const audgTonePointV1Schema = z.preprocess(
  sanitizeAudgTonePointConversion,
  audgTonePointObjectSchema,
)

/** Strict tone-point write schema that rejects a lone half instead of stripping it. */
export const audgTonePointWriteV1Schema = audgTonePointObjectSchema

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
  earphoneModel: audgBoundedTokenSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  tonePoints: z.array(audgTonePointV1Schema),
})

export const audgEarWriteV1Schema = audgEarV1Schema.extend({
  tonePoints: z.array(audgTonePointWriteV1Schema),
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
  weber: audgWeberV1Schema.optional(),
  additionalMasking: z.array(audgAdditionalMaskingPointV1Schema).optional(),
})

/** Strict document write schema used by `applySplConversion` so a lone half cannot be written. */
export const audgDataV1WriteSchema = audgDataV1Schema.extend({
  ears: z.array(audgEarWriteV1Schema),
  uncomfortableLevel: z.array(audgEarWriteV1Schema).optional(),
})

export type AudgDataV1 = z.infer<typeof audgDataV1Schema>
export type AudgEarV1 = z.infer<typeof audgEarV1Schema>
export type AudgTonePointV1 = z.infer<typeof audgTonePointV1Schema>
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

export function formatAudgConversionSource(source: AudgConversionSource): string {
  switch (source) {
    case 'ansi_s3_6':
      return 'ANSI S3.6-2025'
    case 'iso_389_7':
      return 'ISO 389-7:2019'
    case 'device':
      return 'device'
    default: {
      const _exhaustive: never = source
      void _exhaustive
      return ''
    }
  }
}

/**
 * Hearing level for a chart Y or a scoring map.
 * Reads a stored value only and never computes a conversion.
 * Absent and `hl` use the raw `levelDb`. `spl` returns `hearingLevelDbConverted`
 * only when both `hearingLevelDbConverted` and a schema-valid `conversion` are present.
 * Unconverted `spl` and `unknown` are withheld.
 */
export function hearingLevelDb(point: {
  levelDb?: number | null
  levelUnit?: AudgLevelUnit | null
  hearingLevelDbConverted?: number | null
  conversion?: unknown
  conversionWithheld?: unknown
}): number | null {
  if (point.levelDb == null) return null
  const unit = point.levelUnit ?? undefined
  switch (unit) {
    case undefined:
    case 'hl':
      return Number.isFinite(point.levelDb) ? point.levelDb : null
    case 'spl': {
      if (!Number.isFinite(point.levelDb)) return null
      if (point.conversionWithheld !== undefined && point.conversionWithheld !== null) return null
      if (
        typeof point.hearingLevelDbConverted !== 'number' ||
        !Number.isFinite(point.hearingLevelDbConverted)
      ) {
        return null
      }
      if (!audgToneConversionSchema.safeParse(point.conversion).success) {
        return null
      }
      return point.hearingLevelDbConverted
    }
    case 'unknown':
      return null
    default: {
      const _exhaustive: never = unit
      void _exhaustive
      return null
    }
  }
}
