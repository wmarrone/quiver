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
  /** When set, the row is answered if any of these paths has a value. */
  answeredPaths?: readonly string[]
  /** A required consent answered "decline" is the same as leaving it blank. */
  rejectDecline?: boolean
}

const otherTextSchema = freeTextAnswerSchema({ maxLength: undefined } as FreeTextQuestion)

function subFieldQuestion(sub: CompositeSubField, sectionId: string, order: number): Question {
  return { ...sub, sectionId, order }
}

function rowPresenceChecks(
  question: Extract<Question, { type: 'row_grid' }>,
  visible: ReadonlySet<string>,
): FieldCheck[] {
  if (!question.required) return []
  const checks: FieldCheck[] = []
  for (const row of question.rows) {
    const paths = question.columns
      .map((column) => `${question.id}.${row.id}.${column.id}`)
      .filter((path) => visible.has(path))
    if (paths.length === 0) continue
    const covered = question.columns.some(
      (column) => column.required && visible.has(`${question.id}.${row.id}.${column.id}`),
    )
    if (covered) continue
    const path = paths[0]
    if (path == null) continue
    checks.push({ path, required: true, schema: z.unknown(), answeredPaths: paths })
  }
  return checks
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
        required: question.required || row.required,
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
    checks.push(...rowPresenceChecks(question, visible))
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
      rejectDecline: question.type === 'consent' && question.required,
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
  if (check.answeredPaths != null) {
    const answered = check.answeredPaths.some(
      (path) => !isAnswerValueEmpty(answerAt(answers, path)),
    )
    if (answered) return undefined
    return { questionId: check.path, message: 'This question is required' }
  }
  const value = answerAt(answers, check.path)
  if (check.rejectDecline === true && value === 'decline') {
    return { questionId: check.path, message: 'This question is required' }
  }
  if (isAnswerValueEmpty(value)) {
    if (!check.required) return undefined
    return { questionId: check.path, message: 'This question is required' }
  }
  const parsed = check.schema.safeParse(value)
  if (parsed.success) return undefined
  return { questionId: check.path, message: messageFor(parsed.error.issues) }
}
