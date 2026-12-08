import {
  CLINICALLY_REQUIRED_CONCEPTS,
  INTAKE_CONCEPT_BY_KEY,
  isOptionalImportedConsentKey,
  resolveOptionalConsentDecision,
  resolveRequiredConsentDecision,
  validateImportedIntakeAnswers,
  type Dssi11Outcome,
  type Dssi11PublishedReference,
  type ImportedConsentRecord,
  type IntakeCompleteness,
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeDssi11Mapping,
  type IntakeHeaderRoles,
  type IntakeSectionVerification,
  type IntakeUnmappedAnswer,
  type IntakeVerificationState,
  type QuestionnaireSchema,
  type SunoFormDetails,
} from '@quiver/types'
import type { ParsedSunoIntakeSubmission } from '../../../cdr/adapters/suno/sunoIntakeParser'
import { computeCanonicalRawAnswersSha256 } from '../../../cdr/adapters/suno/sunoIntakeSubmissionHashRecipe'
import { evaluateDssi11Outcome } from '../../questionnaires/scorers/dssi11'
import { validateIntakeSnapshotWriteColumns } from './intakeSnapshotWriteSchemas'

export type IntakeProjectionMapping = {
  readonly definitionSlug: string
  readonly definitionVersion: number
  readonly sourceSchemaJson: SunoFormDetails
  readonly headerRolesJson: IntakeHeaderRoles
  readonly conceptMappingsJson: readonly IntakeConceptMappingRule[]
  readonly consentMappingsJson: readonly IntakeConsentMappingRule[]
  readonly sectionVerificationJson: IntakeSectionVerification
  readonly dssi11MappingJson: IntakeDssi11Mapping | null
}

export type ProjectedIntakeSnapshot = {
  readonly submittedName: string | null
  readonly submittedEmail: string | null
  readonly answersJson: Record<string, unknown>
  readonly canonicalAnswersSha256: string
  readonly sectionVerificationJson: IntakeSectionVerification
  readonly conceptVerificationJson: Record<string, IntakeVerificationState>
  readonly completenessJson: IntakeCompleteness
  readonly dssi11Json: Dssi11Outcome
  readonly importedConsentsJson: ImportedConsentRecord[]
  readonly unmappedAnswersJson: IntakeUnmappedAnswer[]
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    const joined = value
      .map((item) => asNonEmptyString(item))
      .filter((item): item is string => item != null)
      .join(', ')
    return joined.length > 0 ? joined : null
  }
  return null
}

function transformSingleValue(
  raw: unknown,
  rule: Extract<IntakeConceptMappingRule, { kind: 'single' }>,
): unknown {
  if (raw == null) return null
  if (typeof raw === 'string' && raw.trim().length === 0) return null

  switch (rule.valueTransform) {
    case 'boolean': {
      if (typeof raw === 'boolean') return raw
      const text = asNonEmptyString(raw)?.toLowerCase()
      if (text == null) return null
      if (['yes', 'true', '1', 'y'].includes(text)) return true
      if (['no', 'false', '0', 'n'].includes(text)) return false
      return null
    }
    case 'number': {
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw
      const text = asNonEmptyString(raw)
      if (text == null) return null
      const parsed = Number(text)
      return Number.isFinite(parsed) ? parsed : null
    }
    case 'option_map': {
      const text = asNonEmptyString(raw)
      if (text == null) return null
      if (rule.optionMap != null) {
        if (text in rule.optionMap) return rule.optionMap[text]
        const lower = text.toLowerCase()
        for (const [k, v] of Object.entries(rule.optionMap)) {
          if (k.toLowerCase() === lower) return v
        }
      }
      return text
    }
    case 'date': {
      const text = asNonEmptyString(raw)
      if (text == null) return null
      const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(text)
      if (isoMatch != null) return isoMatch[1]
      const parsed = new Date(text)
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10)
      return text
    }
    case 'text':
    default:
      return asNonEmptyString(raw)
  }
}

function combineCompositeValues(
  parts: readonly (string | null)[],
  combiner: Extract<IntakeConceptMappingRule, { kind: 'composite' }>['combiner'],
): string | null {
  const nonEmpty = parts.filter((p): p is string => p != null && p.length > 0)
  if (nonEmpty.length === 0) return null
  switch (combiner) {
    case 'join_comma':
      return nonEmpty.join(', ')
    case 'address_us': {
      // [street1, street2?, city, state, postal] -> "street1, street2, city, state postal"
      if (nonEmpty.length >= 3) {
        const last = nonEmpty[nonEmpty.length - 1]
        const prev = nonEmpty[nonEmpty.length - 2]
        const head = nonEmpty.slice(0, -2)
        return [...head, `${prev} ${last}`].join(', ')
      }
      return nonEmpty.join(', ')
    }
    case 'join_space':
    default:
      return nonEmpty.join(' ')
  }
}

function resolveConsentStatus(
  raw: unknown,
  rule: IntakeConsentMappingRule,
): 'agreed' | 'declined' | 'unknown' {
  if (typeof raw === 'boolean') return raw ? 'agreed' : 'declined'
  const text = asNonEmptyString(raw)?.toLowerCase()
  if (text == null) return 'unknown'
  if (rule.agreedValues.some((v) => v.toLowerCase() === text)) return 'agreed'
  if (rule.declinedValues.some((v) => v.toLowerCase() === text)) return 'declined'
  return 'unknown'
}

function resolveSignedAtIso(raw: unknown, fallback: Date): string | null {
  const text = asNonEmptyString(raw)
  if (text == null) return fallback.toISOString()
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? fallback.toISOString() : parsed.toISOString()
}

function isAnswerPresent(value: unknown): boolean {
  if (value == null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return true
}

/**
 * Pure projection of a completed Suno submission onto QVR-45's canonical
 * intake snapshot contract.
 *
 * - Maps concepts via config-driven rules (zero hardcoded Waterloo 3063 IDs).
 * - Never rejects a submission for missing clinically required concepts (`FLO45-4`).
 * - Records unmapped non-ignored answers verbatim in `unmappedAnswersJson`.
 * - Evaluates DSSI-11 directly via `evaluateDssi11Outcome` (`FLO221P-5`, `MQ1`).
 * - Validates all JSON columns through strict write schemas (`BH221P-2`).
 */
export function projectIntakeSubmission(input: {
  readonly submission: ParsedSunoIntakeSubmission
  readonly mapping: IntakeProjectionMapping
  readonly templateSchema?: QuestionnaireSchema | null
  readonly dssi11Reference?: Dssi11PublishedReference | null
}): ProjectedIntakeSnapshot {
  const { submission, mapping } = input
  const rawByQuestionId = new Map<string, unknown>()
  const labelByQuestionId = new Map<string, string | null>()

  for (const q of mapping.sourceSchemaJson.questions) {
    labelByQuestionId.set(q.questionId, q.label)
  }
  for (const answer of submission.answers) {
    rawByQuestionId.set(answer.questionId, answer.rawValue)
    if (answer.label != null && !labelByQuestionId.has(answer.questionId)) {
      labelByQuestionId.set(answer.questionId, answer.label)
    }
  }

  const consumedQuestionIds = new Set<string>(mapping.headerRolesJson.ignoredPracticeQuestionIds)

  const nameParts = mapping.headerRolesJson.submittedNameQuestionIds.map((qid) =>
    asNonEmptyString(rawByQuestionId.get(qid)),
  )
  const submittedName = combineCompositeValues(nameParts, 'join_space')
  for (const qid of mapping.headerRolesJson.submittedNameQuestionIds) consumedQuestionIds.add(qid)

  const submittedEmail =
    mapping.headerRolesJson.submittedEmailQuestionId != null
      ? asNonEmptyString(rawByQuestionId.get(mapping.headerRolesJson.submittedEmailQuestionId))
      : null
  if (mapping.headerRolesJson.submittedEmailQuestionId != null) {
    consumedQuestionIds.add(mapping.headerRolesJson.submittedEmailQuestionId)
  }

  const answersJson: Record<string, unknown> = {}
  const conceptVerificationJson: Record<string, IntakeVerificationState> = {}
  const sourceQuestionIdsByConcept = new Map<string, string[]>()
  const invalidForSchemaQuestionIds = new Set<string>()

  for (const rule of mapping.conceptMappingsJson) {
    conceptVerificationJson[rule.conceptKey] = rule.verificationState
    if (rule.kind === 'single') {
      consumedQuestionIds.add(rule.sourceQuestionId)
      const prev = sourceQuestionIdsByConcept.get(rule.conceptKey) ?? []
      prev.push(rule.sourceQuestionId)
      sourceQuestionIdsByConcept.set(rule.conceptKey, prev)

      const rawValue = rawByQuestionId.get(rule.sourceQuestionId)
      const transformed = transformSingleValue(rawValue, rule)
      if (transformed != null) {
        answersJson[rule.conceptKey] = transformed
      } else if (asNonEmptyString(rawValue) != null) {
        // BH221C-2 / Bob B3: keep unparseable non-empty values in unmappedAnswers rather than dropping them.
        invalidForSchemaQuestionIds.add(rule.sourceQuestionId)
      }
    } else {
      const prev = sourceQuestionIdsByConcept.get(rule.conceptKey) ?? []
      for (const qid of rule.sourceQuestionIds) {
        consumedQuestionIds.add(qid)
        prev.push(qid)
      }
      sourceQuestionIdsByConcept.set(rule.conceptKey, prev)
      const combined = combineCompositeValues(
        rule.sourceQuestionIds.map((qid) => asNonEmptyString(rawByQuestionId.get(qid))),
        rule.combiner,
      )
      if (combined != null) {
        answersJson[rule.conceptKey] = combined
      }
    }
  }

  if (input.templateSchema != null) {
    const check = validateImportedIntakeAnswers(input.templateSchema, answersJson)
    if (!check.ok) {
      // BH221C-2 / Bob B3: move values that fail the stamped template's item-type schema
      // into unmappedAnswersJson so no answered source question is silently dropped.
      for (const err of check.errors) {
        if (err.questionId !== '_unknown' && err.questionId in answersJson) {
          delete answersJson[err.questionId]
          for (const sourceQid of sourceQuestionIdsByConcept.get(err.questionId) ?? []) {
            invalidForSchemaQuestionIds.add(sourceQid)
          }
        }
      }
    }
  }

  const importedConsentsJson: ImportedConsentRecord[] = []
  for (const rule of mapping.consentMappingsJson) {
    consumedQuestionIds.add(rule.sourceQuestionId)
    if (rule.signerQuestionId != null) consumedQuestionIds.add(rule.signerQuestionId)
    if (rule.proxyRelationshipQuestionId != null) {
      consumedQuestionIds.add(rule.proxyRelationshipQuestionId)
    }
    if (rule.signedDateQuestionId != null) consumedQuestionIds.add(rule.signedDateQuestionId)

    const rawStatus = resolveConsentStatus(rawByQuestionId.get(rule.sourceQuestionId), rule)
    const signerName =
      rule.signerQuestionId != null
        ? asNonEmptyString(rawByQuestionId.get(rule.signerQuestionId))
        : null
    const proxyRelationship =
      rule.proxyRelationshipQuestionId != null
        ? asNonEmptyString(rawByQuestionId.get(rule.proxyRelationshipQuestionId))
        : null
    const signedDate =
      rawStatus === 'agreed' || rawStatus === 'declined'
        ? resolveSignedAtIso(
            rule.signedDateQuestionId != null
              ? rawByQuestionId.get(rule.signedDateQuestionId)
              : null,
            submission.originalSubmittedAt,
          )
        : null

    const common = {
      signerName,
      proxyRelationship,
      signedDate,
      source: 'suno' as const,
      sourceFormId: submission.sunoFormId,
      wordingText: rule.wordingText,
    }

    if (isOptionalImportedConsentKey(rule.consentKey)) {
      const resolved = resolveOptionalConsentDecision(rawStatus)
      importedConsentsJson.push({
        consentKey: rule.consentKey,
        status: resolved.status,
        effectiveDecision: resolved.effectiveDecision,
        optedOutByDefault: resolved.optedOutByDefault,
        ...common,
      })
    } else {
      const resolved = resolveRequiredConsentDecision(rawStatus)
      importedConsentsJson.push({
        consentKey: rule.consentKey,
        status: resolved.status,
        effectiveDecision: resolved.effectiveDecision,
        optedOutByDefault: resolved.optedOutByDefault,
        ...common,
      })
    }
  }

  if (mapping.dssi11MappingJson != null) {
    for (const item of mapping.dssi11MappingJson.items) {
      consumedQuestionIds.add(item.sourceQuestionId)
    }
  }

  const dssi11Json = evaluateDssi11Outcome({
    rawAnswersByQuestionId: rawByQuestionId,
    mapping: mapping.dssi11MappingJson,
    reference: input.dssi11Reference,
  })

  const unmappedAnswersJson: IntakeUnmappedAnswer[] = []
  for (const answer of submission.answers) {
    const isInvalidForSchema = invalidForSchemaQuestionIds.has(answer.questionId)
    if (consumedQuestionIds.has(answer.questionId) && !isInvalidForSchema) continue
    const rawStr = asNonEmptyString(answer.rawValue)
    if (rawStr == null) continue
    const baseLabel = labelByQuestionId.get(answer.questionId) ?? answer.label ?? null
    const sourceLabel = isInvalidForSchema
      ? baseLabel != null
        ? `${baseLabel} (invalid for schema)`
        : 'Invalid for schema'
      : baseLabel
    unmappedAnswersJson.push({
      sourceKey: answer.questionId,
      sourceLabel,
      rawValue: rawStr,
    })
  }

  const missingRequired = CLINICALLY_REQUIRED_CONCEPTS.filter(
    (conceptKey) => !isAnswerPresent(answersJson[conceptKey]),
  ).map((conceptKey) => ({
    conceptKey,
    label: INTAKE_CONCEPT_BY_KEY.get(conceptKey)?.label ?? conceptKey,
  }))

  const completenessJson: IntakeCompleteness =
    missingRequired.length === 0
      ? { status: 'complete', missingRequired: [] }
      : { status: 'incomplete', missingRequired }

  const validated = validateIntakeSnapshotWriteColumns({
    sectionVerificationJson: mapping.sectionVerificationJson,
    conceptVerificationJson,
    completenessJson,
    dssi11Json,
    importedConsentsJson,
    unmappedAnswersJson,
  })

  return {
    submittedName,
    submittedEmail,
    answersJson,
    canonicalAnswersSha256: computeCanonicalRawAnswersSha256(submission.answers),
    ...validated,
  }
}
