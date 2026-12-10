import { z } from 'zod'
import { answerMessageForCode } from '../schemas/questionnaires/answerIssue.js'
import {
  answerAt,
  ownAnswerKeys,
  type QuestionnaireAnswers,
} from '../schemas/questionnaires/answers.js'
import { tryParseAnswerPath } from '../schemas/questionnaires/answerPath.js'
import { fieldChecks } from '../schemas/questionnaires/fieldChecks.js'
import { isAnswerValueEmpty } from '../schemas/questionnaires/itemTypes/isAnswerValueEmpty.js'
import { addressablePathsFor } from '../schemas/questionnaires/itemTypes/registry.js'
import type {
  AnswerValidationError,
  AnswerValidationResult,
  QuestionnaireSchema,
} from '../schemas/questionnaires.js'
import { importedConsentRecordSchema } from './consents.js'
import { dssi11OutcomeSchema } from './dssi11Outcome.js'
import {
  DEFAULT_INTAKE_RENDER_TEMPLATES,
  resolveIntakeRenderTemplate,
  type IntakeRenderTemplateRegistry,
} from './templates.js'

export const INTAKE_VERIFICATION_STATES = ['verified', 'unverified'] as const
export type IntakeVerificationState = (typeof INTAKE_VERIFICATION_STATES)[number]

export const INTAKE_DISCREPANCY_FLAGS = [
  'differs_from_cdr',
  'missing_in_cdr',
  'missing_in_intake',
] as const
export type IntakeDiscrepancyFlag = (typeof INTAKE_DISCREPANCY_FLAGS)[number]

export const INTAKE_DEMOGRAPHIC_DISCREPANCY_CONCEPT_KEYS = [
  'full_name',
  'preferred_name',
  'dob',
  'phone.number',
  'email',
  'address',
] as const
export type IntakeDemographicDiscrepancyConceptKey =
  (typeof INTAKE_DEMOGRAPHIC_DISCREPANCY_CONCEPT_KEYS)[number]

const intakeAnswerPathSchema = z
  .string()
  .refine((value) => tryParseAnswerPath(value) != null, 'Invalid intake concept key')

const intakeVerificationStateSchema = z.enum(INTAKE_VERIFICATION_STATES)

/** Concept key + flag only — zero duplicate PHI value copies (BH45R-3). */
export const intakeDiscrepancySchema = z
  .object({
    conceptKey: intakeAnswerPathSchema,
    flag: z.enum(INTAKE_DISCREPANCY_FLAGS),
  })
  .strict()

export type IntakeDiscrepancy = z.infer<typeof intakeDiscrepancySchema>

export const intakeMissingRequiredItemSchema = z
  .object({
    conceptKey: intakeAnswerPathSchema,
    label: z.string().min(1),
  })
  .strict()

export type IntakeMissingRequiredItem = z.infer<typeof intakeMissingRequiredItemSchema>

export const intakeCompletenessSchema = z
  .object({
    status: z.enum(['complete', 'incomplete']),
    missingRequired: z.array(intakeMissingRequiredItemSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status === 'complete' && value.missingRequired.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Complete intake cannot list missingRequired items',
        path: ['missingRequired'],
      })
    }
    if (value.status === 'incomplete' && value.missingRequired.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Incomplete intake must list at least one missingRequired item',
        path: ['missingRequired'],
      })
    }
  })

export type IntakeCompleteness = z.infer<typeof intakeCompletenessSchema>

export const intakeUnmappedAnswerSchema = z
  .object({
    sourceKey: z.string().min(1),
    sourceLabel: z.string().nullable(),
    rawValue: z.string(),
  })
  .strict()

export type IntakeUnmappedAnswer = z.infer<typeof intakeUnmappedAnswerSchema>

export const importedIntakeSnapshotHeaderSchema = z
  .object({
    submittedName: z.string().nullable(),
    submittedEmail: z.string().nullable(),
  })
  .strict()

export type ImportedIntakeSnapshotHeader = z.infer<typeof importedIntakeSnapshotHeaderSchema>

export const intakeSectionVerificationSchema = z
  .object({
    '1': intakeVerificationStateSchema,
    '2': intakeVerificationStateSchema,
    '3': intakeVerificationStateSchema,
    '4': intakeVerificationStateSchema,
  })
  .strict()

export type IntakeSectionVerification = z.infer<typeof intakeSectionVerificationSchema>

/**
 * Single canonical imported intake snapshot contract written and served by
 * QVR-221 and rendered by `@quiver/web` (One-Version Rule).
 *
 * Answer value-shape validation runs via `validateImportedIntakeAnswers` at
 * snapshot write time (QVR-221) and per-snapshot on read so one malformed
 * stored snapshot cannot blank healthy snapshots in the same chart (Bob R2 L1).
 */
export const importedIntakeSnapshotDtoSchema = z
  .object({
    snapshotSlug: z.string().min(1),
    patientSlug: z.string().min(1),
    visitSlug: z.string().min(1).nullable().optional(),
    snapshotVersion: z.number().int().positive().optional(),
    source: z.literal('suno'),
    sourceFormId: z.string().min(1),
    submittedAt: z.string().min(1),
    importedAt: z.string().min(1),
    definitionSlug: z.string().min(1),
    definitionVersion: z.number().int().positive(),
    mappingVersion: z.string().min(1),
    header: importedIntakeSnapshotHeaderSchema,
    answers: z.record(z.string(), z.unknown()),
    sectionVerification: intakeSectionVerificationSchema,
    conceptVerification: z.record(intakeAnswerPathSchema, intakeVerificationStateSchema),
    discrepancies: z.array(intakeDiscrepancySchema),
    completeness: intakeCompletenessSchema,
    dssi11: dssi11OutcomeSchema,
    importedConsents: z.array(importedConsentRecordSchema),
    unmappedAnswers: z.array(intakeUnmappedAnswerSchema),
  })
  .strict()

export type ImportedIntakeSnapshotDto = z.infer<typeof importedIntakeSnapshotDtoSchema>

export const patientIntakeChartResponseSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('not_connected'),
      assignmentActive: z.boolean().optional(),
      snapshots: z.tuple([]),
    })
    .strict(),
  z
    .object({
      status: z.literal('connected'),
      assignmentActive: z.boolean().optional(),
      snapshots: z.array(importedIntakeSnapshotDtoSchema),
    })
    .strict(),
])

export type PatientIntakeChartResponse = z.infer<typeof patientIntakeChartResponseSchema>

const intakeDiscrepancyRecordValuesSchema = z
  .object({
    full_name: z.string().nullable().optional(),
    preferred_name: z.string().nullable().optional(),
    dob: z.string().nullable().optional(),
    'phone.number': z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    address: z.string().nullable().optional(),
  })
  .strict()

export type IntakeDiscrepancyRecordValues = z.infer<typeof intakeDiscrepancyRecordValuesSchema>

export const patientIntakeForVisitResponseSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('not_connected'),
      assignmentActive: z.boolean().optional(),
      snapshot: z.null(),
      discrepanciesChecked: z.boolean().optional(),
      latestSubmittedAt: z.string().nullable().optional(),
    })
    .strict(),
  z
    .object({
      status: z.literal('connected'),
      assignmentActive: z.boolean().optional(),
      snapshot: importedIntakeSnapshotDtoSchema.nullable(),
      discrepanciesChecked: z.boolean().optional(),
      latestSubmittedAt: z.string().nullable().optional(),
      discrepancyRecordValues: intakeDiscrepancyRecordValuesSchema.optional(),
    })
    .strict(),
])

export type PatientIntakeForVisitResponse = z.infer<typeof patientIntakeForVisitResponseSchema>

function selectedAnswerMessage(issues: readonly unknown[]): string {
  for (const issue of issues) {
    if (issue == null || typeof issue !== 'object' || !('params' in issue)) continue
    const params = issue.params
    if (params == null || typeof params !== 'object' || !('code' in params)) continue
    const code = params.code
    if (typeof code !== 'string') continue
    const message = answerMessageForCode(code)
    if (message != null) return message
  }
  return 'Invalid answer'
}

/**
 * Validate imported intake answers against a stamped template's item-type Zod
 * schemas (Bob fold-in 3).
 *
 * - Rejects unknown keys (unmapped answers belong in `unmappedAnswers`).
 * - Allows missing / empty answers (`FLO45-4` — imports are never rejected for
 *   missing clinically required concepts).
 * - Rejects any present non-empty value that fails its template item's schema.
 */
export function validateImportedIntakeAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): AnswerValidationResult {
  const errors: AnswerValidationError[] = []
  const allowed = new Set<string>()
  for (const question of schema.questions) {
    for (const path of addressablePathsFor(question)) allowed.add(path)
  }

  const unknownCount = ownAnswerKeys(answers).filter((key) => !allowed.has(key)).length
  if (unknownCount > 0) {
    errors.push({ questionId: '_unknown', message: 'Unknown answer key', count: unknownCount })
  }

  for (const question of schema.questions) {
    for (const check of fieldChecks(question, allowed, schema.scaleDefinitions ?? [])) {
      if (check.answeredPaths != null) continue
      const value = answerAt(answers, check.path)
      if (isAnswerValueEmpty(value)) continue
      const parsed = check.schema.safeParse(value)
      if (!parsed.success) {
        errors.push({
          questionId: check.path,
          message: selectedAnswerMessage(parsed.error.issues),
        })
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, answers }
}

export type ImportedIntakeSnapshotValidationResult =
  | {
      readonly ok: true
      readonly templateStatus: 'resolved'
      readonly schema: QuestionnaireSchema
      readonly errors: readonly []
    }
  | {
      readonly ok: true
      readonly templateStatus: 'unsupported_version'
      readonly schema: null
      readonly errors: readonly []
    }
  | {
      readonly ok: false
      readonly templateStatus: 'invalid_answers'
      readonly schema: QuestionnaireSchema
      readonly errors: readonly AnswerValidationError[]
    }

/**
 * Resolve a snapshot's stamped template version and validate its `answers` map.
 * Used per-snapshot in the staff viewer so one malformed stored snapshot shows
 * its own error state without blanking healthy snapshots (Bob R2 L1).
 */
export function validateImportedIntakeSnapshot(
  snapshot: ImportedIntakeSnapshotDto,
  registry: IntakeRenderTemplateRegistry = DEFAULT_INTAKE_RENDER_TEMPLATES,
): ImportedIntakeSnapshotValidationResult {
  const schema = resolveIntakeRenderTemplate(
    snapshot.definitionSlug,
    snapshot.definitionVersion,
    registry,
  )
  if (schema == null) {
    return { ok: true, templateStatus: 'unsupported_version', schema: null, errors: [] }
  }
  const result = validateImportedIntakeAnswers(schema, snapshot.answers)
  if (!result.ok) {
    return {
      ok: false,
      templateStatus: 'invalid_answers',
      schema,
      errors: result.errors,
    }
  }
  return { ok: true, templateStatus: 'resolved', schema, errors: [] }
}
