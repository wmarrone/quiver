import { answerMessageForCode } from './answerIssue.js'
import { ownAnswerKeys, type QuestionnaireAnswers } from './answers.js'
import { acceptVisibleAnswers } from './acceptVisibleAnswers.js'
import { fieldChecks, issueForField } from './fieldChecks.js'
import { addressablePathsFor, storedAnswer } from './itemTypes/registry.js'
import type {
  AnswerValidationError,
  AnswerValidationResult,
  QuestionnaireSchema,
} from '../questionnaires.js'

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

/** Drop hidden paths. A visible scalar value passes through that type's prune. */
export function omitHiddenAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): QuestionnaireAnswers {
  const accepted = acceptVisibleAnswers(schema, answers)
  const omitted: QuestionnaireAnswers = {}
  for (const question of accepted.questions) {
    for (const path of addressablePathsFor(question)) {
      if (!Object.hasOwn(accepted.answers, path)) continue
      omitted[path] = storedAnswer(question, path, accepted.answers[path])
    }
  }
  return omitted
}

/** @deprecated Alias of omitHiddenAnswers. Visibility has one walk. */
export function pruneToVisibleAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): QuestionnaireAnswers {
  return omitHiddenAnswers(schema, answers)
}

/**
 * Validate answers against a questionnaire schema for submit.
 * Unknown keys are rejected. Hidden paths are omitted. Required hidden questions are skipped.
 */
export function validateQuestionnaireAnswers(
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

  const accepted = acceptVisibleAnswers(schema, answers)
  const visible = new Set<string>(accepted.visiblePaths)
  for (const question of accepted.questions) {
    for (const check of fieldChecks(question, visible)) {
      const issue = issueForField(check, accepted.answers, selectedAnswerMessage)
      if (issue != null) errors.push(issue)
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, answers: omitHiddenAnswers(schema, answers) }
}
