import { z } from 'zod'
import type { QuiverAppointmentTypeKey } from '../quiverAppointmentTypes.js'
import {
  intakeReviewPatchSectionSchema,
  intakeReviewStoredSectionSchema,
} from './careIntakeReview.js'
import { resultsOutcomeSectionSchema } from './careResultsOutcome.js'

/**
 * Arrow Care visit workspace & counseling state spine (QVR-268).
 *
 * One visit-scoped counseling state store (`care_visit_workspace`) with per-section optimistic
 * versions, closed section keys, and a static typed schema registry that downstream Wave 1 cards
 * plug into without modifying the table, route, or service.
 */

export const CARE_VISIT_WORKSPACE_SECTION_KEYS = [
  'intakeReview',
  'earCheck',
  'resultsOutcome',
  'styleSelection',
  'coveragePresentation',
  'baselineGoals',
  'fitVerification',
  'firstListen',
] as const

export type CareVisitWorkspaceSectionKey = (typeof CARE_VISIT_WORKSPACE_SECTION_KEYS)[number]

export const CARE_VISIT_WORKSPACE_STEP_KEYS = [
  'intake',
  'ear-check',
  'results',
  'selection',
  'coverage',
  'goals',
  'fit-rem',
] as const

export type CareVisitWorkspaceStepKey = (typeof CARE_VISIT_WORKSPACE_STEP_KEYS)[number]

export const CARE_VISIT_STEP_TO_SECTION: Record<
  CareVisitWorkspaceStepKey,
  CareVisitWorkspaceSectionKey
> = {
  intake: 'intakeReview',
  'ear-check': 'earCheck',
  results: 'resultsOutcome',
  selection: 'styleSelection',
  coverage: 'coveragePresentation',
  goals: 'baselineGoals',
  'fit-rem': 'fitVerification',
}

/** Fixed clinical labels for `'not_needed'` steps (Flo Q3(b), Flo R2 P-6). */
export const CARE_WORKSPACE_NOT_NEEDED_REASONS = {
  medical_referral_hold: 'On hold for medical clearance',
  medical_referral: 'Referred to a physician after testing',
  no_aids_recommended: 'No hearing aids recommended',
  deferred: 'Patient deferred',
  declined: 'Patient declined',
} as const

export type CareWorkspaceNotNeededReason = keyof typeof CARE_WORKSPACE_NOT_NEEDED_REASONS

export const CARE_WORKSPACE_NOT_NEEDED_REASON_KEYS = [
  'medical_referral_hold',
  'medical_referral',
  'no_aids_recommended',
  'deferred',
  'declined',
] as const satisfies readonly CareWorkspaceNotNeededReason[]

/**
 * Static section schema registry (Bob R1 #2).
 *
 * Schema evolution contract:
 * - Every shipped section payload carries an integer `schemaVersion` starting at `1`.
 * - Additive changes within a version add optional fields or defaults so stored rows keep parsing.
 * - Breaking changes increment `schemaVersion` and validate reads with a discriminated union
 *   while writes accept the latest version.
 * - Unshipped sections stay `null` and reject PATCH writes with `400` (`SECTION_NOT_SHIPPED`).
 */
export const CARE_VISIT_WORKSPACE_SECTION_SCHEMAS = {
  intakeReview: intakeReviewStoredSectionSchema,
  earCheck: null,
  resultsOutcome: resultsOutcomeSectionSchema,
  styleSelection: null,
  coveragePresentation: null,
  baselineGoals: null,
  fitVerification: null,
  firstListen: null,
} as const satisfies Record<CareVisitWorkspaceSectionKey, z.ZodType | null>

/**
 * Per-section client PATCH input schemas. Defaults to the stored schema for sections
 * whose DB and PATCH shapes match; sections with server-owned stamps (`intakeReview`)
 * register a separate strict PATCH schema here (Blackhat BH222P-5).
 */
export const CARE_VISIT_WORKSPACE_PATCH_SCHEMAS = {
  intakeReview: intakeReviewPatchSectionSchema,
  earCheck: null,
  resultsOutcome: resultsOutcomeSectionSchema,
  styleSelection: null,
  coveragePresentation: null,
  baselineGoals: null,
  fitVerification: null,
  firstListen: null,
} as const satisfies Record<CareVisitWorkspaceSectionKey, z.ZodType | null>

export type CareVisitWorkspaceSectionSchemas = typeof CARE_VISIT_WORKSPACE_SECTION_SCHEMAS

export type SectionPayloadOf<K extends CareVisitWorkspaceSectionKey> =
  CareVisitWorkspaceSectionSchemas[K] extends z.ZodType
    ? z.infer<CareVisitWorkspaceSectionSchemas[K]>
    : never

/** Injectable schema map for service tests and pure status/hold helpers. */
export type CareVisitWorkspaceSectionSchemaMap = Partial<
  Record<CareVisitWorkspaceSectionKey, z.ZodType | null>
>

/** Pre-Zod UTF-8 JSON body ceiling (64 KiB, BH268R-3 / BH268P-2). */
export const CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES = 65_536

export const CARE_VISIT_WORKSPACE_RAIL_MODES = [
  'eval',
  'fitting',
  'eval_and_fitting',
  'unmapped',
  'unsupported',
] as const

export type CareVisitWorkspaceRailMode = (typeof CARE_VISIT_WORKSPACE_RAIL_MODES)[number]

export function railModeForAppointmentTypeKey(
  key: QuiverAppointmentTypeKey | null,
): CareVisitWorkspaceRailMode {
  switch (key) {
    case 'testing':
      return 'eval'
    case 'fitting':
      return 'fitting'
    case 'test_and_fit':
      return 'eval_and_fitting'
    case 'other':
      return 'unsupported'
    default:
      return 'unmapped'
  }
}

export const CARE_VISIT_WORKSPACE_STEP_STATUS_VALUES = [
  'not_started',
  'done',
  'not_needed',
] as const

export type CareVisitWorkspaceStepStatusValue =
  (typeof CARE_VISIT_WORKSPACE_STEP_STATUS_VALUES)[number]

export interface CareVisitWorkspaceStepStatus {
  status: CareVisitWorkspaceStepStatusValue
  reason?: CareWorkspaceNotNeededReason
}

export interface CareVisitWorkspaceSectionEnvelope {
  data: unknown | null
  version: number
  unreadable?: true
}

export interface CareVisitWorkspacePriorEvaluationContext {
  visitSlug: string
  visitDate: string | null
  resultsOutcome: unknown | null
  styleSelection: unknown | null
  coveragePresentation: unknown | null
}

export const CARE_VISIT_WORKSPACE_REFERRAL_HOLD_SOURCES = [
  'intake_hold',
  'results_referral',
] as const

export type CareVisitWorkspaceReferralHoldSource =
  (typeof CARE_VISIT_WORKSPACE_REFERRAL_HOLD_SOURCES)[number]

export interface CareVisitWorkspaceActivePriorReferralHold {
  visitSlug: string
  visitDate: string | null
  source: CareVisitWorkspaceReferralHoldSource
}

export interface CareVisitWorkspaceCapabilities {
  canRecordReferralHold: boolean
  canEditReferralHold: boolean
  canMarkIntakeReviewed: boolean
  canClearReferralHold: boolean
  canRemoveReferralInError: boolean
}

export interface CareVisitWorkspaceResponse {
  workspaceSlug: string | null
  patientSlug: string
  visitSlug: string
  visitDate: string | null
  appointmentTypeKey: QuiverAppointmentTypeKey | null
  appointmentTypeName: string | null
  railMode: CareVisitWorkspaceRailMode
  sections: Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>
  stepStatuses: Record<CareVisitWorkspaceStepKey, CareVisitWorkspaceStepStatus>
  priorEvaluationContext: CareVisitWorkspacePriorEvaluationContext | null
  activePriorReferralHold: CareVisitWorkspaceActivePriorReferralHold | null
  /** True when the prior-visit walk skipped >= 1 unparseable section (BH268P-5). */
  priorReferralHoldUnknown: boolean
  /**
   * True when another non-canceled/non-no-show visit for this patient starts after this visit
   * and has already taken place (FLO224P-7 / FLO224P-7a, Bob d8047d9a #1). Optional on the wire
   * for Web-before-API rolling deploy safety; always populated by the API and treated fail-closed
   * (`?? true`) on the web if absent.
   */
  hasLaterVisitTakenPlace?: boolean
  /**
   * Server-computed action capabilities for this principal (QVR-222 Bob 12 / AC 16).
   * Optional on the wire for rolling deploy safety; treated fail-closed (`?? false`) on the web.
   */
  capabilities?: CareVisitWorkspaceCapabilities
}

export interface PatchCareVisitWorkspaceRequest {
  sectionKey: CareVisitWorkspaceSectionKey
  expectedVersion: number
  payload: unknown
}

export interface PatchCareVisitWorkspaceResponse {
  workspaceSlug: string
  sectionKey: CareVisitWorkspaceSectionKey
  data: unknown
  version: number
}

export interface CareVisitWorkspaceVersionConflict {
  code: 'VERSION_CONFLICT'
  sectionKey: CareVisitWorkspaceSectionKey
  currentVersion: number
}

const careVisitWorkspaceSectionKeySchema = z.enum(CARE_VISIT_WORKSPACE_SECTION_KEYS)
const careWorkspaceNotNeededReasonSchema = z.enum(CARE_WORKSPACE_NOT_NEEDED_REASON_KEYS)
const quiverAppointmentTypeKeySchema = z.enum(['testing', 'fitting', 'test_and_fit', 'other'])

export const careVisitWorkspaceSectionEnvelopeSchema = z
  .object({
    data: z.unknown().transform((v) => (v === undefined ? null : v)),
    version: z.number().int().min(0),
    unreadable: z.literal(true).optional(),
  })
  .strict()

export const careVisitWorkspaceStepStatusSchema = z
  .object({
    status: z.enum(CARE_VISIT_WORKSPACE_STEP_STATUS_VALUES),
    reason: careWorkspaceNotNeededReasonSchema.optional(),
  })
  .strict()

export const careVisitWorkspacePriorEvaluationContextSchema = z
  .object({
    visitSlug: z.string().min(1),
    visitDate: z.string().nullable(),
    resultsOutcome: z.unknown().transform((v) => (v === undefined ? null : v)),
    styleSelection: z.unknown().transform((v) => (v === undefined ? null : v)),
    coveragePresentation: z.unknown().transform((v) => (v === undefined ? null : v)),
  })
  .strict()

export const careVisitWorkspaceActivePriorReferralHoldSchema = z
  .object({
    visitSlug: z.string().min(1),
    visitDate: z.string().nullable(),
    source: z.enum(CARE_VISIT_WORKSPACE_REFERRAL_HOLD_SOURCES),
  })
  .strict()

export const careVisitWorkspaceCapabilitiesSchema = z
  .object({
    canRecordReferralHold: z.boolean(),
    canEditReferralHold: z.boolean(),
    canMarkIntakeReviewed: z.boolean(),
    canClearReferralHold: z.boolean(),
    canRemoveReferralInError: z.boolean(),
  })
  .strict()

export const careVisitWorkspaceResponseSchema = z
  .object({
    workspaceSlug: z.string().min(1).nullable(),
    patientSlug: z.string().min(1),
    visitSlug: z.string().min(1),
    visitDate: z.string().nullable(),
    appointmentTypeKey: quiverAppointmentTypeKeySchema.nullable(),
    appointmentTypeName: z.string().nullable(),
    railMode: z.enum(CARE_VISIT_WORKSPACE_RAIL_MODES),
    sections: z
      .object({
        intakeReview: careVisitWorkspaceSectionEnvelopeSchema,
        earCheck: careVisitWorkspaceSectionEnvelopeSchema,
        resultsOutcome: careVisitWorkspaceSectionEnvelopeSchema,
        styleSelection: careVisitWorkspaceSectionEnvelopeSchema,
        coveragePresentation: careVisitWorkspaceSectionEnvelopeSchema,
        baselineGoals: careVisitWorkspaceSectionEnvelopeSchema,
        fitVerification: careVisitWorkspaceSectionEnvelopeSchema,
        firstListen: careVisitWorkspaceSectionEnvelopeSchema,
      })
      .strict(),
    stepStatuses: z
      .object({
        intake: careVisitWorkspaceStepStatusSchema,
        'ear-check': careVisitWorkspaceStepStatusSchema,
        results: careVisitWorkspaceStepStatusSchema,
        selection: careVisitWorkspaceStepStatusSchema,
        coverage: careVisitWorkspaceStepStatusSchema,
        goals: careVisitWorkspaceStepStatusSchema,
        'fit-rem': careVisitWorkspaceStepStatusSchema,
      })
      .strict(),
    priorEvaluationContext: careVisitWorkspacePriorEvaluationContextSchema.nullable(),
    activePriorReferralHold: careVisitWorkspaceActivePriorReferralHoldSchema.nullable(),
    priorReferralHoldUnknown: z.boolean(),
    hasLaterVisitTakenPlace: z.boolean().optional(),
    capabilities: careVisitWorkspaceCapabilitiesSchema.optional(),
  })
  .strict()

export const patchCareVisitWorkspaceRequestSchema = z
  .object({
    sectionKey: careVisitWorkspaceSectionKeySchema,
    expectedVersion: z.number().int().min(0),
    payload: z.unknown(),
  })
  .strict()

export const patchCareVisitWorkspaceResponseSchema = z
  .object({
    workspaceSlug: z.string().min(1),
    sectionKey: careVisitWorkspaceSectionKeySchema,
    data: z.unknown(),
    version: z.number().int().min(1),
  })
  .strict()

export const careVisitWorkspaceVersionConflictSchema = z
  .object({
    code: z.literal('VERSION_CONFLICT'),
    sectionKey: careVisitWorkspaceSectionKeySchema,
    currentVersion: z.number().int().min(0),
  })
  .strict()
