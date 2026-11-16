import type { AnswerPath } from './answerPath.js'
import type { QuestionnaireAnswers } from './answers.js'
import { evaluateShowIf } from './showIf.js'
import type { ShowIfRule } from './itemTypes/shared.js'

export type VisibilityStep = {
  path: AnswerPath
  showIf?: ShowIfRule
}

export type VisibleAnswerWalk = {
  answers: QuestionnaireAnswers
  visiblePaths: AnswerPath[]
}

/**
 * Walk steps in order. Show-if reads the accepted map.
 * A step that fails is omitted, so a later rule cannot see it.
 */
export function visibleAnswersInOrder(
  steps: readonly VisibilityStep[],
  raw: QuestionnaireAnswers,
  accepted: QuestionnaireAnswers,
): VisibleAnswerWalk {
  const answers: QuestionnaireAnswers = { ...accepted }
  const visiblePaths: AnswerPath[] = []
  for (const step of steps) {
    if (step.showIf != null && !evaluateShowIf(step.showIf, answers)) continue
    if (!Object.hasOwn(accepted, step.path)) visiblePaths.push(step.path)
    if (Object.hasOwn(raw, step.path)) answers[step.path] = raw[step.path]
  }
  return { answers, visiblePaths }
}
