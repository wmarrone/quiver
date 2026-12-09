import { z } from 'zod'
import { tryParseAnswerPath } from '../schemas/questionnaires/answerPath.js'
import { IMPORTED_CONSENT_KEYS } from './consents.js'
import { INTAKE_VERIFICATION_STATES, intakeSectionVerificationSchema } from './snapshotDto.js'
import { ARROW_PATIENT_INTAKE_SLUG } from './templates.js'

/** Strict opaque Suno form ID pattern (BH221P-1). Rejects `/`, `..`, `%`, whitespace. */
export const SUNO_FORM_ID_PATTERN = /^[A-Za-z0-9_-]+$/
export const sunoFormIdSchema = z
  .string()
  .trim()
  .min(1, 'Suno form ID is required')
  .max(64, 'Suno form ID must be 64 characters or fewer')
  .regex(
    SUNO_FORM_ID_PATTERN,
    'Suno form ID may contain only letters, digits, underscores, and hyphens',
  )

/** Strict opaque Suno question ID pattern for non-PHI `keep` JSON columns (BH221P-2). */
export const SUNO_QUESTION_ID_PATTERN = /^[A-Za-z0-9_.:-]+$/
export const sunoQuestionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(SUNO_QUESTION_ID_PATTERN, 'Invalid Suno question ID')

const intakeConceptKeySchema = z
  .string()
  .refine((value) => tryParseAnswerPath(value) != null, 'Invalid intake concept key')

export const intakeHeaderRolesSchema = z
  .object({
    submittedNameQuestionIds: z.array(sunoQuestionIdSchema).default([]),
    submittedEmailQuestionId: sunoQuestionIdSchema.nullable().default(null),
    ignoredPracticeQuestionIds: z.array(sunoQuestionIdSchema).default([]),
  })
  .strict()

export type IntakeHeaderRoles = z.infer<typeof intakeHeaderRolesSchema>

export const intakeCompositeCombinerSchema = z.enum(['join_space', 'join_comma', 'address_us'])
export type IntakeCompositeCombiner = z.infer<typeof intakeCompositeCombinerSchema>

export const intakeConceptMappingRuleSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('single'),
      conceptKey: intakeConceptKeySchema,
      sourceQuestionId: sunoQuestionIdSchema,
      verificationState: z.enum(INTAKE_VERIFICATION_STATES).default('verified'),
      valueTransform: z.enum(['text', 'date', 'boolean', 'number', 'option_map']).default('text'),
      optionMap: z.record(z.string(), z.union([z.string(), z.boolean(), z.number()])).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('composite'),
      conceptKey: intakeConceptKeySchema,
      sourceQuestionIds: z.array(sunoQuestionIdSchema).min(2),
      combiner: intakeCompositeCombinerSchema,
      verificationState: z.enum(INTAKE_VERIFICATION_STATES).default('verified'),
    })
    .strict(),
])

export type IntakeConceptMappingRule = z.infer<typeof intakeConceptMappingRuleSchema>

export const intakeConsentMappingRuleSchema = z
  .object({
    consentKey: z.enum(IMPORTED_CONSENT_KEYS),
    sourceQuestionId: sunoQuestionIdSchema,
    signerQuestionId: sunoQuestionIdSchema.nullable().default(null),
    proxyRelationshipQuestionId: sunoQuestionIdSchema.nullable().default(null),
    signedDateQuestionId: sunoQuestionIdSchema.nullable().default(null),
    wordingText: z.string().nullable().default(null),
    agreedValues: z.array(z.string().min(1)).default(['yes', 'true', 'agreed', 'i agree']),
    declinedValues: z.array(z.string().min(1)).default(['no', 'false', 'declined', 'i decline']),
  })
  .strict()

export type IntakeConsentMappingRule = z.infer<typeof intakeConsentMappingRuleSchema>

export const intakeDssi11MappingItemSchema = z
  .object({
    itemKey: z.string().min(1).max(64),
    sourceQuestionId: sunoQuestionIdSchema,
    observedPrompt: z.string().min(1),
  })
  .strict()

export const intakeDssi11OptionBandMappingSchema = z
  .object({
    label: z.string().min(1),
    points: z.number().finite(),
  })
  .strict()

export const intakeDssi11MappingSchema = z
  .object({
    items: z.array(intakeDssi11MappingItemSchema),
    observedOptionBands: z.array(intakeDssi11OptionBandMappingSchema),
  })
  .strict()

export type IntakeDssi11Mapping = z.infer<typeof intakeDssi11MappingSchema>

export const sunoFormQuestionSchema = z
  .object({
    questionId: sunoQuestionIdSchema,
    label: z.string(),
    fieldType: z.string().default('text'),
    required: z.boolean().default(false),
    options: z.array(z.string()).default([]),
  })
  .strict()

export type SunoFormQuestion = z.infer<typeof sunoFormQuestionSchema>

export const sunoFormDetailsSchema = z
  .object({
    formId: sunoFormIdSchema,
    title: z.string().nullable(),
    questions: z.array(sunoFormQuestionSchema),
  })
  .strict()

export type SunoFormDetails = z.infer<typeof sunoFormDetailsSchema>

export const intakeAssignmentStatusSchema = z.enum(['not_connected', 'active', 'drifted'])
export type IntakeAssignmentStatus = z.infer<typeof intakeAssignmentStatusSchema>

export const intakeDriftEventDtoSchema = z
  .object({
    slug: z.string().min(1),
    mappingVersionNumber: z.number().int().positive(),
    submissionsCheckedCount: z.number().int().nonnegative(),
    driftedSubmissionsCount: z.number().int().nonnegative(),
    unknownQuestionIds: z.array(sunoQuestionIdSchema),
    missingQuestionIds: z.array(sunoQuestionIdSchema),
    changedOptionQuestionIds: z.array(sunoQuestionIdSchema),
    detectedAt: z.string().min(1),
  })
  .strict()

export type IntakeDriftEventDto = z.infer<typeof intakeDriftEventDtoSchema>

export const intakeMappingVersionSummarySchema = z
  .object({
    slug: z.string().min(1),
    versionNumber: z.number().int().positive(),
    definitionSlug: z.literal(ARROW_PATIENT_INTAKE_SLUG),
    definitionVersion: z.number().int().positive(),
    sourceSchemaFingerprint: z.string().length(64),
    headerRoles: intakeHeaderRolesSchema,
    conceptMappings: z.array(intakeConceptMappingRuleSchema),
    consentMappings: z.array(intakeConsentMappingRuleSchema),
    sectionVerification: intakeSectionVerificationSchema,
    dssi11Mapping: intakeDssi11MappingSchema.nullable(),
    createdAt: z.string().min(1),
  })
  .strict()

export type IntakeMappingVersionSummary = z.infer<typeof intakeMappingVersionSummarySchema>

export const orgIntakeAssignmentSummarySchema = z
  .object({
    slug: z.string().min(1),
    sunoFormId: sunoFormIdSchema,
    sunoFormTitle: z.string().nullable(),
    activeMappingVersionNumber: z.number().int().positive().nullable(),
    lastSyncedAt: z.string().nullable(),
    lastDriftDetectedAt: z.string().nullable(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  .strict()

export type OrgIntakeAssignmentSummary = z.infer<typeof orgIntakeAssignmentSummarySchema>

export const orgIntakeAssignmentResponseSchema = z
  .object({
    status: intakeAssignmentStatusSchema,
    assignment: orgIntakeAssignmentSummarySchema.nullable(),
    activeMapping: intakeMappingVersionSummarySchema.nullable(),
    mappingVersions: z.array(intakeMappingVersionSummarySchema),
    recentDriftEvents: z.array(intakeDriftEventDtoSchema),
  })
  .strict()

export type OrgIntakeAssignmentResponse = z.infer<typeof orgIntakeAssignmentResponseSchema>

export const proposeIntakeAssignmentRequestSchema = z
  .object({
    sunoFormId: sunoFormIdSchema,
  })
  .strict()

export type ProposeIntakeAssignmentRequest = z.infer<typeof proposeIntakeAssignmentRequestSchema>

export const proposeIntakeAssignmentResponseSchema = z
  .object({
    sunoFormId: sunoFormIdSchema,
    sunoFormTitle: z.string().nullable(),
    sourceSchemaFingerprint: z.string().length(64),
    questions: z.array(sunoFormQuestionSchema),
    proposedHeaderRoles: intakeHeaderRolesSchema,
    proposedConceptMappings: z.array(intakeConceptMappingRuleSchema),
    proposedConsentMappings: z.array(intakeConsentMappingRuleSchema),
    proposedSectionVerification: intakeSectionVerificationSchema,
    proposedDssi11Mapping: intakeDssi11MappingSchema.nullable(),
  })
  .strict()

export type ProposeIntakeAssignmentResponse = z.infer<typeof proposeIntakeAssignmentResponseSchema>

/**
 * Operator write schema for creating/updating a practice intake assignment and
 * appending a new immutable mapping version.
 * Pinned strictly to `ARROW_PATIENT_INTAKE_SLUG` (`'arrow-patient-intake'`) so
 * `'stub-patient-intake'` or any other slug is rejected with HTTP 400 (Bob item 6b).
 */
export const upsertIntakeAssignmentRequestSchema = z
  .object({
    sunoFormId: sunoFormIdSchema,
    sunoFormTitle: z.string().max(255).nullable().optional(),
    definitionSlug: z.literal(ARROW_PATIENT_INTAKE_SLUG),
    definitionVersion: z.number().int().positive(),
    sourceSchemaFingerprint: z.string().length(64),
    sourceSchema: sunoFormDetailsSchema,
    headerRoles: intakeHeaderRolesSchema,
    conceptMappings: z.array(intakeConceptMappingRuleSchema),
    consentMappings: z.array(intakeConsentMappingRuleSchema).default([]),
    sectionVerification: intakeSectionVerificationSchema,
    dssi11Mapping: intakeDssi11MappingSchema.nullable().default(null),
  })
  .strict()

export type UpsertIntakeAssignmentRequest = z.infer<typeof upsertIntakeAssignmentRequestSchema>
