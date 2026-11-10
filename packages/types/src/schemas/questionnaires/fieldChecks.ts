import { z, type ZodTypeAny } from 'zod'
import { answerAt, type QuestionnaireAnswers } from './answers.js'
import { isAnswerValueEmpty } from './itemTypes/isAnswerValueEmpty.js'
import {
  answerSchema as freeTextAnswerSchema,
  type FreeTextQuestion,
} from './itemTypes/freeText.js'
import { scaleValueSchema, type ScaleDefinition } from './itemTypes/scale.js'
import { answerSchemaFor } from './itemTypes/registry.js'
import type { CompositeSubField } from './itemTypes/composite.js'
import type { Question } from '../questionnaires.js'

export type FieldCheck = {
  path: string
  required: boolean
  schema: ZodTypeAny
}

const otherTextSchema = freeTextAnswerSchema({ maxLength: undefined } as FreeTextQuestion)

function subFieldQuestion(sub: CompositeSubField, sectionId: string, order: number): Question {
  return { ...sub, sectionId, order }
}

function skipCheck(
  question: { id: string; skip?: { enabled: boolean } },
  visible: ReadonlySet<string>,
): FieldCheck[] {
  if (question.skip?.enabled !== true) return []
  const path = `${question.id}.skip`
  if (!visible.has(path)) return []
  return [{ path, required: false, schema: z.boolean() }]
}

export function fieldChecks(
  question: Question,
  visible: ReadonlySet<string>,
  scaleDefinitions: readonly ScaleDefinition[] = [],
): FieldCheck[] {
  if (question.type === 'scale_grid') {
    const checks = skipCheck(question, visible)
    for (const row of question.rows) {
      const path = `${question.id}.${row.id}`
      if (!visible.has(path)) continue
      const definition = scaleDefinitions.find((item) => item.id === row.scaleDefinitionId)
      checks.push({
        path,
        required: row.required,
        schema: definition == null ? z.never() : scaleValueSchema(definition),
      })
    }
    return checks
  }
  if (question.type === 'row_grid') {
    const checks = skipCheck(question, visible)
    for (const row of question.rows) {
      question.columns.forEach((column, index) => {
        const path = `${question.id}.${row.id}.${column.id}`
        if (!visible.has(path)) return
        checks.push({
          path,
          required: column.required,
          schema: answerSchemaFor(subFieldQuestion(column, question.sectionId, index)),
        })
      })
    }
    return checks
  }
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
