import type { QuestionnaireAnswers } from './answers.js'
import type { ShowIfRule } from './itemTypes/shared.js'

function answerAt(answers: QuestionnaireAnswers, path: string): unknown {
  return Object.hasOwn(answers, path) ? answers[path] : undefined
}

function optionSelected(answer: unknown, value: string | number | boolean): boolean {
  if (Array.isArray(answer)) return answer.includes(value)
  return answer === value
}

/** Evaluate whether a showIf rule passes given current answers. */
export function evaluateShowIf(rule: ShowIfRule, answers: QuestionnaireAnswers): boolean {
  const answer = answerAt(answers, rule.path)
  switch (rule.operator) {
    case 'equals':
      return optionSelected(answer, rule.value)
    case 'not_equals':
      if (!Object.hasOwn(answers, rule.path)) return false
      return !optionSelected(answer, rule.value)
    case 'in':
      if (Array.isArray(answer)) {
        return answer.some((entry) => rule.values.some((value) => value === entry))
      }
      return rule.values.some((value) => value === answer)
    case 'answered':
      return answer !== undefined && answer !== null && answer !== ''
  }
}
