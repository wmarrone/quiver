import { parseAnswerPath, type AnswerPath } from './answerPath.js'
import type { QuestionnaireAnswers } from './answers.js'
import { evaluateShowIf } from './showIf.js'
import { allowOtherCode } from './itemTypes/shared.js'
import { addressablePathsFor } from './itemTypes/registry.js'
import { validateCompositeFields, type CompositeQuestion } from './itemTypes/composite.js'
import { rowGridComposite, type RowGridQuestion } from './itemTypes/rowGrid.js'
import type { ScaleGridQuestion } from './itemTypes/scaleGrid.js'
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

function isScaleGrid(question: Question): question is ScaleGridQuestion {
  return question.type === 'scale_grid'
}

function isRowGrid(question: Question): question is RowGridQuestion {
  return question.type === 'row_grid'
}

function takeSkip(
  question: { id: string; skip?: { enabled: boolean } },
  raw: QuestionnaireAnswers,
  accepted: QuestionnaireAnswers,
): VisibleAnswerWalk {
  if (question.skip?.enabled !== true) return { answers: accepted, visiblePaths: [] }
  return copyPath(parseAnswerPath(`${question.id}.skip`), raw, accepted)
}

function skipIsTrue(question: { id: string }, accepted: QuestionnaireAnswers): boolean {
  const path = `${question.id}.skip`
  return Object.hasOwn(accepted, path) && accepted[path] === true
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
  path: AnswerPath,
  raw: QuestionnaireAnswers,
  accepted: QuestionnaireAnswers,
): VisibleAnswerWalk {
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
    if (isScaleGrid(question)) {
      const skip = takeSkip(question, raw, accepted)
      accepted = skip.answers
      visiblePaths.push(...skip.visiblePaths)
      if (!skipIsTrue(question, accepted)) {
        for (const row of question.rows) {
          const step = visibleAnswersInOrder(
            [{ path: parseAnswerPath(`${question.id}.${row.id}`), showIf: row.showIf }],
            raw,
            accepted,
          )
          accepted = step.answers
          visiblePaths.push(...step.visiblePaths)
        }
      }
      continue
    }
    if (isRowGrid(question)) {
      const skip = takeSkip(question, raw, accepted)
      accepted = skip.answers
      visiblePaths.push(...skip.visiblePaths)
      if (!skipIsTrue(question, accepted)) {
        const synthetic = rowGridComposite(question)
        for (const row of question.rows) {
          if (row.showIf != null && !evaluateShowIf(row.showIf, accepted)) continue
          const result = validateCompositeFields(
            synthetic,
            raw,
            `${question.id}.${row.id}`,
            accepted,
          )
          accepted = result.answers
          visiblePaths.push(...result.visiblePaths)
        }
      }
      continue
    }
    const main = copyPath(addressablePathsFor(question)[0], raw, accepted)
    accepted = main.answers
    visiblePaths.push(...main.visiblePaths)
    if (!otherSelected(question, accepted)) continue
    const other = copyPath(parseAnswerPath(`${question.id}.other`), raw, accepted)
    accepted = other.answers
    visiblePaths.push(...other.visiblePaths)
  }
  return { answers: accepted, visiblePaths, questions }
}
