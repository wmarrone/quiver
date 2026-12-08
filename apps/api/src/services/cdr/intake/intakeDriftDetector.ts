import {
  sunoQuestionIdSchema,
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeDssi11Mapping,
  type IntakeHeaderRoles,
  type SunoFormDetails,
} from '@quiver/types'
import type { ParsedSunoIntakeSubmission } from '../../../cdr/adapters/suno/sunoIntakeParser'
import { validateIntakeDriftEventWriteColumns } from './intakeSnapshotWriteSchemas'

export type IntakeDriftCheckMapping = {
  readonly sourceSchemaJson: SunoFormDetails
  readonly headerRolesJson: IntakeHeaderRoles
  readonly conceptMappingsJson: readonly IntakeConceptMappingRule[]
  readonly consentMappingsJson: readonly IntakeConsentMappingRule[]
  readonly dssi11MappingJson: IntakeDssi11Mapping | null
}

export type IntakeDriftSummary = {
  readonly hasDrift: boolean
  readonly submissionsCheckedCount: number
  readonly driftedSubmissionsCount: number
  readonly unknownQuestionIds: string[]
  readonly missingQuestionIds: string[]
  readonly changedOptionQuestionIds: string[]
}

function collectKnownQuestionIds(mapping: IntakeDriftCheckMapping): Set<string> {
  const known = new Set<string>()
  for (const q of mapping.sourceSchemaJson.questions) known.add(q.questionId)
  for (const id of mapping.headerRolesJson.submittedNameQuestionIds) known.add(id)
  if (mapping.headerRolesJson.submittedEmailQuestionId != null) {
    known.add(mapping.headerRolesJson.submittedEmailQuestionId)
  }
  for (const id of mapping.headerRolesJson.ignoredPracticeQuestionIds) known.add(id)
  for (const rule of mapping.conceptMappingsJson) {
    if (rule.kind === 'single') known.add(rule.sourceQuestionId)
    else for (const id of rule.sourceQuestionIds) known.add(id)
  }
  for (const rule of mapping.consentMappingsJson) {
    known.add(rule.sourceQuestionId)
    if (rule.signerQuestionId != null) known.add(rule.signerQuestionId)
    if (rule.proxyRelationshipQuestionId != null) known.add(rule.proxyRelationshipQuestionId)
    if (rule.signedDateQuestionId != null) known.add(rule.signedDateQuestionId)
  }
  if (mapping.dssi11MappingJson != null) {
    for (const item of mapping.dssi11MappingJson.items) known.add(item.sourceQuestionId)
  }
  return known
}

function collectRequiredMappedQuestionIds(mapping: IntakeDriftCheckMapping): Set<string> {
  const required = new Set<string>()
  for (const q of mapping.sourceSchemaJson.questions) {
    if (q.required) required.add(q.questionId)
  }
  return required
}

function collectAllowedOptionsByQuestionId(
  mapping: IntakeDriftCheckMapping,
): Map<string, Set<string>> {
  const allowed = new Map<string, Set<string>>()
  for (const q of mapping.sourceSchemaJson.questions) {
    if (q.options.length > 0) {
      allowed.set(q.questionId, new Set(q.options.map((opt) => opt.trim().toLowerCase())))
    }
  }
  return allowed
}

function extractStringValues(raw: unknown): string[] {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed.length > 0 ? [trimmed] : []
  }
  if (Array.isArray(raw)) {
    return raw.flatMap((item) => extractStringValues(item))
  }
  return []
}

export type IntakeDriftAccumulator = {
  recordSubmission(submission: ParsedSunoIntakeSubmission): void
  finalize(): IntakeDriftSummary
}

/**
 * Streaming non-PHI drift accumulator (Bob SF1 / BH221P-2): inspects one submission at
 * a time so memory stays O(unique question IDs) regardless of backfill size.
 */
export function createIntakeDriftAccumulator(
  mapping: IntakeDriftCheckMapping,
): IntakeDriftAccumulator {
  const knownIds = collectKnownQuestionIds(mapping)
  const requiredIds = collectRequiredMappedQuestionIds(mapping)
  const allowedOptions = collectAllowedOptionsByQuestionId(mapping)

  const unknownIds = new Set<string>()
  const missingIds = new Set<string>()
  const changedOptionIds = new Set<string>()
  let submissionsCheckedCount = 0
  let driftedSubmissionsCount = 0

  return {
    recordSubmission(submission: ParsedSunoIntakeSubmission): void {
      submissionsCheckedCount++
      const seenInSubmission = new Set<string>()
      let submissionDrifted = false

      for (const answer of submission.answers) {
        seenInSubmission.add(answer.questionId)
        if (!knownIds.has(answer.questionId)) {
          if (sunoQuestionIdSchema.safeParse(answer.questionId).success) {
            unknownIds.add(answer.questionId)
            submissionDrifted = true
          }
          continue
        }

        const allowed = allowedOptions.get(answer.questionId)
        if (allowed != null) {
          for (const val of extractStringValues(answer.rawValue)) {
            if (!allowed.has(val.toLowerCase())) {
              changedOptionIds.add(answer.questionId)
              submissionDrifted = true
              break
            }
          }
        }
      }

      for (const reqId of requiredIds) {
        if (!seenInSubmission.has(reqId)) {
          missingIds.add(reqId)
          submissionDrifted = true
        }
      }

      if (submissionDrifted) driftedSubmissionsCount++
    },

    finalize(): IntakeDriftSummary {
      const validated = validateIntakeDriftEventWriteColumns({
        unknownQuestionIdsJson: [...unknownIds].sort(),
        missingQuestionIdsJson: [...missingIds].sort(),
        changedOptionQuestionIdsJson: [...changedOptionIds].sort(),
      })

      const hasDrift =
        validated.unknownQuestionIdsJson.length > 0 ||
        validated.missingQuestionIdsJson.length > 0 ||
        validated.changedOptionQuestionIdsJson.length > 0

      return {
        hasDrift,
        submissionsCheckedCount,
        driftedSubmissionsCount,
        unknownQuestionIds: validated.unknownQuestionIdsJson,
        missingQuestionIds: validated.missingQuestionIdsJson,
        changedOptionQuestionIds: validated.changedOptionQuestionIdsJson,
      }
    },
  }
}

/**
 * Pure non-PHI drift detector (BH221P-2): emits ONLY counts and strict opaque
 * Suno question IDs — never answer values, labels, or patient fields.
 */
export function detectIntakeDrift(input: {
  readonly mapping: IntakeDriftCheckMapping
  readonly submissions: readonly ParsedSunoIntakeSubmission[]
}): IntakeDriftSummary {
  const accumulator = createIntakeDriftAccumulator(input.mapping)
  for (const submission of input.submissions) {
    accumulator.recordSubmission(submission)
  }
  return accumulator.finalize()
}
