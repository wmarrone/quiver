import { z } from 'zod'

export const UNMATCHED_INTAKE_REASONS = ['patient_not_synced', 'missing_patient_id'] as const
export type UnmatchedIntakeReason = (typeof UNMATCHED_INTAKE_REASONS)[number]

/** Exact banner copy required by FLO221P-6. */
export const UNMATCHED_INTAKE_BANNER =
  'View only. Fix the patient link in Suno. The intake attaches to the chart on the next sync.'

/** Exact reason labels required by Q221-F2. */
export const UNMATCHED_REASON_LABELS: Readonly<Record<UnmatchedIntakeReason, string>> =
  Object.freeze({
    patient_not_synced: 'Patient not synced yet',
    missing_patient_id: 'No patient link on the submission',
  })

/** Exact row hint on `missing_patient_id` required by FLO221P-6. */
export const UNMATCHED_MISSING_PATIENT_ID_HINT =
  "Suno can't link this one automatically. Tell your Arrow Care admin."

/** Exact row hint on rows past the automatic retry window required by FLO221P2-1. */
export const UNMATCHED_RETRY_EXPIRED_HINT =
  'No longer retried automatically. Tell your Arrow Care admin.'

export const unmatchedIntakeReasonSchema = z.enum(UNMATCHED_INTAKE_REASONS)

/**
 * Per-submission row for the view-only Unmatched intake queue (FLO221P2-1, Q221-F2).
 * Carries header/routing metadata only — zero clinical answers.
 */
export const unmatchedIntakeRowSchema = z
  .object({
    snapshotSlug: z.string().min(1),
    sunoSubmissionId: z.string().min(1),
    sunoPatientId: z.string().min(1).nullable(),
    sunoFormId: z.string().min(1),
    snapshotVersion: z.number().int().positive(),
    submittedName: z.string().nullable(),
    submittedEmail: z.string().nullable(),
    /** Original submission time used to count waiting duration (FLO221P2-1). */
    originalSubmittedAt: z.string().min(1),
    /** Effective latest revision timestamp. */
    submittedAt: z.string().min(1),
    importedAt: z.string().min(1),
    unmatchedReason: unmatchedIntakeReasonSchema,
    /** True when a `patient_not_synced` row has passed the 30-day automatic retry window (FLO221P2-1). */
    retryExpired: z.boolean(),
  })
  .strict()

export type UnmatchedIntakeRow = z.infer<typeof unmatchedIntakeRowSchema>

export const unmatchedIntakeListResponseSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('not_connected'),
      assignmentActive: z.boolean().optional(),
      items: z.tuple([]),
      page: z.number().int().positive(),
      pageSize: z.number().int().positive(),
      total: z.literal(0),
    })
    .strict(),
  z
    .object({
      status: z.literal('connected'),
      assignmentActive: z.boolean().optional(),
      items: z.array(unmatchedIntakeRowSchema),
      page: z.number().int().positive(),
      pageSize: z.number().int().positive(),
      total: z.number().int().nonnegative(),
    })
    .strict(),
])

export type UnmatchedIntakeListResponse = z.infer<typeof unmatchedIntakeListResponseSchema>

export const unmatchedIntakesListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(['originalSubmittedAt', 'submittedAt', 'importedAt']).default('originalSubmittedAt'),
  order: z.enum(['asc', 'desc']).default('asc'),
})

export type UnmatchedIntakesListQuery = z.input<typeof unmatchedIntakesListQuerySchema>
export type ParsedUnmatchedIntakesListQuery = z.infer<typeof unmatchedIntakesListQuerySchema>
