import { z } from 'zod'
import {
  dssi11OutcomeSchema,
  importedConsentRecordSchema,
  importedIntakeSnapshotDtoSchema,
  intakeCompletenessSchema,
  intakeConceptMappingRuleSchema,
  intakeConsentMappingRuleSchema,
  intakeDssi11MappingSchema,
  intakeHeaderRolesSchema,
  intakeSectionVerificationSchema,
  intakeUnmappedAnswerSchema,
  sunoFormDetailsSchema,
  sunoQuestionIdSchema,
  type Dssi11Outcome,
  type ImportedConsentRecord,
  type IntakeCompleteness,
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeDssi11Mapping,
  type IntakeHeaderRoles,
  type IntakeSectionVerification,
  type IntakeUnmappedAnswer,
  type IntakeVerificationState,
  type SunoFormDetails,
} from '@quiver/types'

/**
 * Strict Zod write guards for every QVR-221 JSON column (BH221P-2).
 *
 * `keep`-classified columns in `infra/ops/sanitize/classification-map.yaml`
 * pass through sanitization unchanged, so writes MUST validate through `.strict()`
 * schemas that reject unknown keys and arbitrary free text.
 */

export const writeSectionVerificationSchema = intakeSectionVerificationSchema
export const writeConceptVerificationSchema =
  importedIntakeSnapshotDtoSchema.shape.conceptVerification
export const writeCompletenessSchema = intakeCompletenessSchema
export const writeDssi11Schema = dssi11OutcomeSchema
export const writeImportedConsentsSchema = z.array(importedConsentRecordSchema)
export const writeUnmappedAnswersSchema = z.array(intakeUnmappedAnswerSchema)
export const writeDriftQuestionIdListSchema = z.array(sunoQuestionIdSchema)
export const writeSourceSchemaJsonSchema = sunoFormDetailsSchema
export const writeHeaderRolesJsonSchema = intakeHeaderRolesSchema
export const writeConceptMappingsJsonSchema = z.array(intakeConceptMappingRuleSchema)
export const writeConsentMappingsJsonSchema = z.array(intakeConsentMappingRuleSchema)
export const writeDssi11MappingJsonSchema = intakeDssi11MappingSchema.nullable()

export type ValidatedSnapshotWriteColumns = {
  readonly sectionVerificationJson: IntakeSectionVerification
  readonly conceptVerificationJson: Record<string, IntakeVerificationState>
  readonly completenessJson: IntakeCompleteness
  readonly dssi11Json: Dssi11Outcome
  readonly importedConsentsJson: ImportedConsentRecord[]
  readonly unmappedAnswersJson: IntakeUnmappedAnswer[]
}

export function validateIntakeSnapshotWriteColumns(input: {
  sectionVerificationJson: unknown
  conceptVerificationJson: unknown
  completenessJson: unknown
  dssi11Json: unknown
  importedConsentsJson: unknown
  unmappedAnswersJson: unknown
}): ValidatedSnapshotWriteColumns {
  return {
    sectionVerificationJson: writeSectionVerificationSchema.parse(input.sectionVerificationJson),
    conceptVerificationJson: writeConceptVerificationSchema.parse(input.conceptVerificationJson),
    completenessJson: writeCompletenessSchema.parse(input.completenessJson),
    dssi11Json: writeDssi11Schema.parse(input.dssi11Json),
    importedConsentsJson: writeImportedConsentsSchema.parse(input.importedConsentsJson),
    unmappedAnswersJson: writeUnmappedAnswersSchema.parse(input.unmappedAnswersJson),
  }
}

export type ValidatedDriftEventWriteColumns = {
  readonly unknownQuestionIdsJson: string[]
  readonly missingQuestionIdsJson: string[]
  readonly changedOptionQuestionIdsJson: string[]
}

export function validateIntakeDriftEventWriteColumns(input: {
  unknownQuestionIdsJson: unknown
  missingQuestionIdsJson: unknown
  changedOptionQuestionIdsJson: unknown
}): ValidatedDriftEventWriteColumns {
  return {
    unknownQuestionIdsJson: writeDriftQuestionIdListSchema.parse(input.unknownQuestionIdsJson),
    missingQuestionIdsJson: writeDriftQuestionIdListSchema.parse(input.missingQuestionIdsJson),
    changedOptionQuestionIdsJson: writeDriftQuestionIdListSchema.parse(
      input.changedOptionQuestionIdsJson,
    ),
  }
}

export type ValidatedMappingVersionWriteColumns = {
  readonly sourceSchemaJson: SunoFormDetails
  readonly headerRolesJson: IntakeHeaderRoles
  readonly conceptMappingsJson: IntakeConceptMappingRule[]
  readonly consentMappingsJson: IntakeConsentMappingRule[]
  readonly sectionVerificationJson: IntakeSectionVerification
  readonly dssi11MappingJson: IntakeDssi11Mapping | null
}

export function validateIntakeMappingVersionWriteColumns(input: {
  sourceSchemaJson: unknown
  headerRolesJson: unknown
  conceptMappingsJson: unknown
  consentMappingsJson: unknown
  sectionVerificationJson: unknown
  dssi11MappingJson: unknown
}): ValidatedMappingVersionWriteColumns {
  return {
    sourceSchemaJson: writeSourceSchemaJsonSchema.parse(input.sourceSchemaJson),
    headerRolesJson: writeHeaderRolesJsonSchema.parse(input.headerRolesJson),
    conceptMappingsJson: writeConceptMappingsJsonSchema.parse(input.conceptMappingsJson),
    consentMappingsJson: writeConsentMappingsJsonSchema.parse(input.consentMappingsJson),
    sectionVerificationJson: writeSectionVerificationSchema.parse(input.sectionVerificationJson),
    dssi11MappingJson: writeDssi11MappingJsonSchema.parse(input.dssi11MappingJson),
  }
}
