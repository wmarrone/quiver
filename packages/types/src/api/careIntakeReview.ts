import { z } from 'zod'
import {
  MEDICAL_REFERRAL_REASON_CODES,
  RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS,
  reasonCodeRequiresSummaryNote,
} from './careResultsOutcome.js'

/**
 * Arrow Care `intakeReview` workspace section contract and status extractor (QVR-222).
 *
 * Three distinct strict schemas enforce server-owned stamps and zero numeric user IDs on the wire:
 * - `intakeReviewStoredSectionSchema`: DB-persisted shape (`actorUserId`, `actingAsUserId`)
 * - `intakeReviewPatchSectionSchema`: client PATCH input shape (rejects unknown/difference keys)
 * - `intakeReviewWireSectionSchema`: hydrated GET/PATCH response shape (`*DisplayName`, zero user IDs)
 */

export const INTAKE_REVIEW_HISTORY_MAX_EVENTS = 20

/** Single closed audit vocabulary shared across `intakeReview` and `resultsOutcome` (BH222S-3, Bob #6). */
export const REFERRAL_TRANSITION_AUDIT_VALUES = [
  'hold_recorded',
  'hold_edited',
  'removed_entered_in_error',
  'cleared_medical_clearance',
  'cleared_prior_hold',
  'intake_reviewed',
] as const

export type ReferralTransitionAuditValue = (typeof REFERRAL_TRANSITION_AUDIT_VALUES)[number]

export const RESULTS_REFERRAL_TRANSITION_AUDIT_VALUES = [
  'removed_entered_in_error',
  'cleared_medical_clearance',
  'cleared_prior_hold',
] as const satisfies readonly ReferralTransitionAuditValue[]

export type ResultsReferralTransitionAuditValue =
  (typeof RESULTS_REFERRAL_TRANSITION_AUDIT_VALUES)[number]

export const INTAKE_HOLD_KINDS = ['none', 'held', 'cleared', 'removed_in_error'] as const
export type IntakeHoldKind = (typeof INTAKE_HOLD_KINDS)[number]

export const INTAKE_HOLD_CLEARED_SOURCES = ['this_visit_hold', 'prior_visit_hold', 'both'] as const
export type IntakeHoldClearedSource = (typeof INTAKE_HOLD_CLEARED_SOURCES)[number]

const holdNoteSchema = z.string().trim().max(RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS)
const reasonCodeSchema = z.enum(MEDICAL_REFERRAL_REASON_CODES)
const auditEventTypeSchema = z.enum(REFERRAL_TRANSITION_AUDIT_VALUES)
const isoTimestampSchema = z.string().min(1)
const userIdSchema = z.number().int().positive()
const nullableUserIdSchema = userIdSchema.nullable()
const displayNameSchema = z.string().min(1)
const nullableDisplayNameSchema = displayNameSchema.nullable()
const clearedSourceSchema = z.enum(INTAKE_HOLD_CLEARED_SOURCES)

function validateHeldNote(
  hold: { kind: string; reasonCode?: string; note?: string },
  ctx: z.RefinementCtx,
): void {
  if (
    hold.kind === 'held' &&
    hold.reasonCode != null &&
    reasonCodeRequiresSummaryNote(hold.reasonCode) &&
    (hold.note == null || hold.note.length === 0)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['hold', 'note'],
      message: 'A note is required when selecting Other medical concern.',
    })
  }
}

// ---------------------------------------------------------------------------
// 1. Stored DB schema (server-owned IDs & timestamps; registered for GET & prior-visit walk)
// ---------------------------------------------------------------------------

const storedHoldSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      kind: z.literal('held'),
      reasonCode: reasonCodeSchema,
      note: holdNoteSchema,
      recordedAt: isoTimestampSchema,
      recordedByUserId: userIdSchema,
      recordedActingAsUserId: nullableUserIdSchema,
      updatedAt: isoTimestampSchema,
      updatedByUserId: userIdSchema,
      updatedActingAsUserId: nullableUserIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('cleared'),
      clearedSource: clearedSourceSchema,
      clearedPriorHoldVisitSlug: z.string().min(1).nullable(),
      clearedAt: isoTimestampSchema,
      clearedByUserId: userIdSchema,
      clearedActingAsUserId: nullableUserIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('removed_in_error'),
      removedAt: isoTimestampSchema,
      removedByUserId: userIdSchema,
      removedActingAsUserId: nullableUserIdSchema,
    })
    .strict(),
])

const storedReviewSchema = z
  .object({
    snapshotSlug: z.string().min(1).nullable(),
    snapshotVersion: z.number().int().positive().nullable(),
    reviewedAt: isoTimestampSchema,
    reviewedByUserId: userIdSchema,
    reviewedActingAsUserId: nullableUserIdSchema,
  })
  .strict()

const storedHistoryEventSchema = z
  .object({
    eventType: auditEventTypeSchema,
    occurredAt: isoTimestampSchema,
    actorUserId: userIdSchema,
    actingAsUserId: nullableUserIdSchema,
  })
  .strict()

export const intakeReviewStoredSectionSchema = z
  .object({
    schemaVersion: z.literal(1),
    hold: storedHoldSchema,
    review: storedReviewSchema.nullable(),
    history: z.array(storedHistoryEventSchema).max(INTAKE_REVIEW_HISTORY_MAX_EVENTS),
  })
  .strict()
  .superRefine((val, ctx) => validateHeldNote(val.hold, ctx))

export type IntakeReviewStoredSection = z.infer<typeof intakeReviewStoredSectionSchema>
export type IntakeReviewStoredHistoryEvent = z.infer<typeof storedHistoryEventSchema>

// ---------------------------------------------------------------------------
// 2. Hydrated wire DTO schema (GET & PATCH responses — zero numeric user IDs)
// ---------------------------------------------------------------------------

const wireHoldSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      kind: z.literal('held'),
      reasonCode: reasonCodeSchema,
      note: holdNoteSchema,
      recordedAt: isoTimestampSchema,
      recordedByDisplayName: displayNameSchema,
      recordedActingAsDisplayName: nullableDisplayNameSchema,
      updatedAt: isoTimestampSchema,
      updatedByDisplayName: displayNameSchema,
      updatedActingAsDisplayName: nullableDisplayNameSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('cleared'),
      clearedSource: clearedSourceSchema,
      clearedPriorHoldVisitSlug: z.string().min(1).nullable(),
      clearedAt: isoTimestampSchema,
      clearedByDisplayName: displayNameSchema,
      clearedActingAsDisplayName: nullableDisplayNameSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('removed_in_error'),
      removedAt: isoTimestampSchema,
      removedByDisplayName: displayNameSchema,
      removedActingAsDisplayName: nullableDisplayNameSchema,
    })
    .strict(),
])

const wireReviewSchema = z
  .object({
    snapshotSlug: z.string().min(1).nullable(),
    snapshotVersion: z.number().int().positive().nullable(),
    reviewedAt: isoTimestampSchema,
    reviewedByDisplayName: displayNameSchema,
    reviewedActingAsDisplayName: nullableDisplayNameSchema,
  })
  .strict()

const wireHistoryEventSchema = z
  .object({
    eventType: auditEventTypeSchema,
    occurredAt: isoTimestampSchema,
    actorDisplayName: displayNameSchema,
    actingAsDisplayName: nullableDisplayNameSchema,
  })
  .strict()

export const intakeReviewWireSectionSchema = z
  .object({
    schemaVersion: z.literal(1),
    hold: wireHoldSchema,
    review: wireReviewSchema.nullable(),
    history: z.array(wireHistoryEventSchema).max(INTAKE_REVIEW_HISTORY_MAX_EVENTS),
  })
  .strict()
  .superRefine((val, ctx) => validateHeldNote(val.hold, ctx))

export type IntakeReviewWireSection = z.infer<typeof intakeReviewWireSectionSchema>
export type IntakeReviewWireHistoryEvent = z.infer<typeof wireHistoryEventSchema>

// ---------------------------------------------------------------------------
// 3. Strict PATCH input schema (rejects difference/unknown keys; echoed stamps ignored by server)
// ---------------------------------------------------------------------------

const patchHoldSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      kind: z.literal('held'),
      reasonCode: reasonCodeSchema,
      note: holdNoteSchema.default(''),
      recordedAt: isoTimestampSchema.optional(),
      recordedByDisplayName: displayNameSchema.optional(),
      recordedActingAsDisplayName: nullableDisplayNameSchema.optional(),
      recordedByUserId: userIdSchema.optional(),
      recordedActingAsUserId: nullableUserIdSchema.optional(),
      updatedAt: isoTimestampSchema.optional(),
      updatedByDisplayName: displayNameSchema.optional(),
      updatedActingAsDisplayName: nullableDisplayNameSchema.optional(),
      updatedByUserId: userIdSchema.optional(),
      updatedActingAsUserId: nullableUserIdSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('cleared'),
      clearedSource: clearedSourceSchema.optional(),
      clearedPriorHoldVisitSlug: z.string().min(1).nullable().optional(),
      clearedAt: isoTimestampSchema.optional(),
      clearedByDisplayName: displayNameSchema.optional(),
      clearedActingAsDisplayName: nullableDisplayNameSchema.optional(),
      clearedByUserId: userIdSchema.optional(),
      clearedActingAsUserId: nullableUserIdSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('removed_in_error'),
      removedAt: isoTimestampSchema.optional(),
      removedByDisplayName: displayNameSchema.optional(),
      removedActingAsDisplayName: nullableDisplayNameSchema.optional(),
      removedByUserId: userIdSchema.optional(),
      removedActingAsUserId: nullableUserIdSchema.optional(),
    })
    .strict(),
])

const patchReviewSchema = z
  .object({
    snapshotSlug: z.string().min(1).nullable(),
    snapshotVersion: z.number().int().positive().nullable(),
    reviewedAt: isoTimestampSchema.optional(),
    reviewedByDisplayName: displayNameSchema.optional(),
    reviewedActingAsDisplayName: nullableDisplayNameSchema.optional(),
    reviewedByUserId: userIdSchema.optional(),
    reviewedActingAsUserId: nullableUserIdSchema.optional(),
  })
  .strict()

const patchHistoryEventSchema = z
  .object({
    eventType: auditEventTypeSchema,
    occurredAt: isoTimestampSchema,
    actorDisplayName: displayNameSchema.optional(),
    actingAsDisplayName: nullableDisplayNameSchema.optional(),
    actorUserId: userIdSchema.optional(),
    actingAsUserId: nullableUserIdSchema.optional(),
  })
  .strict()

export const intakeReviewPatchSectionSchema = z
  .object({
    schemaVersion: z.literal(1),
    hold: patchHoldSchema,
    review: patchReviewSchema.nullable().optional(),
    markReviewed: z.boolean().optional(),
    history: z.array(patchHistoryEventSchema).max(INTAKE_REVIEW_HISTORY_MAX_EVENTS).optional(),
  })
  .strict()
  .superRefine((val, ctx) => validateHeldNote(val.hold, ctx))

export type IntakeReviewPatchSection = z.infer<typeof intakeReviewPatchSectionSchema>

// ---------------------------------------------------------------------------
// 4. Pure status extractor (accepts stored or wire section shapes)
// ---------------------------------------------------------------------------

const DOWNSTREAM_AFTER_INTAKE = [
  'ear-check',
  'results',
  'selection',
  'coverage',
  'goals',
  'fit-rem',
] as const

export interface IntakeReviewExtractedStatus {
  complete: boolean
  referralHoldActive?: boolean
  referralHoldCleared?: boolean
  notNeededDownstream?: {
    steps: readonly ('ear-check' | 'results' | 'selection' | 'coverage' | 'goals' | 'fit-rem')[]
    reason: 'medical_referral_hold'
  } | null
}

function parseForStatusExtraction(
  payload: unknown,
): { holdKind: IntakeHoldKind; hasReview: boolean } | null {
  const stored = intakeReviewStoredSectionSchema.safeParse(payload)
  if (stored.success) {
    return { holdKind: stored.data.hold.kind, hasReview: stored.data.review != null }
  }
  const wire = intakeReviewWireSectionSchema.safeParse(payload)
  if (wire.success) {
    return { holdKind: wire.data.hold.kind, hasReview: wire.data.review != null }
  }
  return null
}

/**
 * Pure status extractor for `CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS.intakeReview`.
 *
 * State × review-stamp mapping:
 * - `held` (with or without review) -> `complete: true`, `referralHoldActive: true`, cascades all 6 downstream steps
 * - `cleared` -> `complete: hasReview`, `referralHoldCleared: true`
 * - `removed_in_error` -> `complete: hasReview`, `referralHoldCleared: false`
 * - `none` -> `complete: hasReview`, no hold or clearance
 */
export function extractIntakeReviewStatus(payload: unknown): IntakeReviewExtractedStatus {
  const extracted = parseForStatusExtraction(payload)
  if (extracted == null) {
    return { complete: false }
  }
  if (extracted.holdKind === 'held') {
    return {
      complete: true,
      referralHoldActive: true,
      referralHoldCleared: false,
      notNeededDownstream: {
        steps: DOWNSTREAM_AFTER_INTAKE,
        reason: 'medical_referral_hold',
      },
    }
  }
  if (extracted.holdKind === 'cleared') {
    return {
      complete: extracted.hasReview,
      referralHoldActive: false,
      referralHoldCleared: true,
      notNeededDownstream: null,
    }
  }
  return {
    complete: extracted.hasReview,
    referralHoldActive: false,
    referralHoldCleared: false,
    notNeededDownstream: null,
  }
}
