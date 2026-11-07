import { tryParseAnswerPath, type AnswerPath } from './answerPath.js'
import type { QuestionnaireAnswers } from './answers.js'
import { evaluateShowIf } from './showIf.js'
import { allowOtherCode } from './itemTypes/shared.js'
import { addressablePathsFor } from './itemTypes/registry.js'
import { validateCompositeFields, type CompositeQuestion } from './itemTypes/composite.js'
import { visibleAnswersInOrder, type VisibleAnswerWalk } from './visibleAnswers.js'
import type { Question, QuestionnaireSchema } from '../questionnaires.js'

export type AcceptedVisibility = VisibleAnswerWalk & {
  questions: Question[]
}

function orderedQuestions(schema: QuestionnaireSchema): Question[] {
  return schema.questions
    .map((question, index) => ({ question, index }))
    .sort((a, b) => a.question.order - b.question.order || a.index - b.index)
    .map((entry) => entry.question)
}

function isComposite(question: Question): question is CompositeQuestion {
  return question.type === 'composite'
}

function otherSelected(question: Question, accepted: QuestionnaireAnswers): boolean {
  if (question.type !== 'single_select' && question.type !== 'multi_select') return false
  const code = allowOtherCode(question.options)
  if (code == null) return false
  const value = Object.hasOwn(accepted, question.id) ? accepted[question.id] : undefined
  if (Array.isArray(value)) return value.includes(code)
  return value === code
}

function copyPath(
  path: AnswerPath | undefined,
  raw: QuestionnaireAnswers,
  accepted: QuestionnaireAnswers,
): VisibleAnswerWalk {
  if (path == null) return { answers: accepted, visiblePaths: [] }
  return visibleAnswersInOrder([{ path }], raw, accepted)
}

/** One question-order pass. Show-if reads only answers already accepted as visible. */
export function acceptVisibleAnswers(
  schema: QuestionnaireSchema,
  raw: QuestionnaireAnswers,
): AcceptedVisibility {
  let accepted: QuestionnaireAnswers = {}
  const visiblePaths: AnswerPath[] = []
  const questions: Question[] = []
  for (const question of orderedQuestions(schema)) {
    if (question.showIf != null && !evaluateShowIf(question.showIf, accepted)) continue
    questions.push(question)
    if (isComposite(question)) {
      const result = validateCompositeFields(question, raw, question.id, accepted)
      accepted = result.answers
      visiblePaths.push(...result.visiblePaths)
      continue
    }
    const main = copyPath(addressablePathsFor(question)[0], raw, accepted)
    accepted = main.answers
    visiblePaths.push(...main.visiblePaths)
    if (!otherSelected(question, accepted)) continue
    const other = copyPath(tryParseAnswerPath(`${question.id}.other`) ?? undefined, raw, accepted)
    accepted = other.answers
    visiblePaths.push(...other.visiblePaths)
  }
  return { answers: accepted, visiblePaths, questions }
}
