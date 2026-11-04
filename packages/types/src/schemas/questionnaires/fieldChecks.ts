import type { ZodTypeAny } from 'zod'
import { z } from 'zod'
import { ANSWER_TOO_LONG_CODE, ANSWER_TOO_LONG_MESSAGE } from './answerIssue.js'
import { answerAt, type QuestionnaireAnswers } from './answers.js'
import { isAnswerValueEmpty } from './itemTypes/isAnswerValueEmpty.js'
import { answerSchemaFor } from './itemTypes/registry.js'
import type { CompositeSubField } from './itemTypes/composite.js'
import type { Question } from '../questionnaires.js'

export type FieldCheck = {
  path: string
  required: boolean
  schema: ZodTypeAny
}

const otherTextSchema = z.string().superRefine((value, ctx) => {
  if (value.length > 4000) {
    ctx.addIssue({
      code: 'custom',
      message: ANSWER_TOO_LONG_MESSAGE,
      params: { code: ANSWER_TOO_LONG_CODE },
    })
  }
})

function subFieldQuestion(sub: CompositeSubField, sectionId: string, order: number): Question {
  return { ...sub, sectionId, order }
}

export function fieldChecks(question: Question, visible: ReadonlySet<string>): FieldCheck[] {
  if (question.type === 'composite') {
    const checks: FieldCheck[] = []
    question.subFields.forEach((sub, index) => {
      const path = `${question.id}.${sub.id}`
      if (!visible.has(path)) return
      checks.push({
        path,
        required: sub.required,
        schema: answerSchemaFor(subFieldQuestion(sub, question.sectionId, index)),
      })
    })
    return checks
  }
  const checks: FieldCheck[] = []
  if (visible.has(question.id)) {
    checks.push({
      path: question.id,
      required: question.required,
      schema: answerSchemaFor(question),
    })
  }
  const otherPath = `${question.id}.other`
  if (visible.has(otherPath)) {
    checks.push({ path: otherPath, required: true, schema: otherTextSchema })
  }
  return checks
}

export function issueForField(
  check: FieldCheck,
  answers: QuestionnaireAnswers,
  messageFor: (issues: readonly unknown[]) => string,
): { questionId: string; message: string } | undefined {
  const value = answerAt(answers, check.path)
  if (isAnswerValueEmpty(value)) {
    if (!check.required) return undefined
    return { questionId: check.path, message: 'This question is required' }
  }
  const parsed = check.schema.safeParse(value)
  if (parsed.success) return undefined
  return { questionId: check.path, message: messageFor(parsed.error.issues) }
}
