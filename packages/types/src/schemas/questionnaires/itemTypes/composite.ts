import { z } from 'zod'
import { parseAnswerPath, tryParseAnswerPath, type AnswerPath } from '../answerPath.js'
import type { QuestionnaireAnswers } from '../answers.js'
import { visibleAnswersInOrder, type VisibleAnswerWalk } from '../visibleAnswers.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { questionIdField, selectOptionSchema, showIfRuleSchema, type ShowIfRule } from './shared.js'
import { isoDateField } from '../../_fields.js'

const subFieldBase = {
  id: questionIdField,
  prompt: z.string().min(1).max(2000),
  helpText: z.string().max(2000).optional(),
  required: z.boolean().default(true),
  showIf: showIfRuleSchema.optional(),
}

const subFieldOptionSchema = selectOptionSchema.superRefine((option, ctx) => {
  if (option.allowOther === true) {
    ctx.addIssue({
      code: 'custom',
      message: 'allowOther is not allowed on a composite sub-field',
    })
  }
})

const singleSelectSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('single_select'),
  options: z.array(subFieldOptionSchema).min(1),
})

const multiSelectSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('multi_select'),
  options: z.array(subFieldOptionSchema).min(1),
  minSelections: z.number().int().min(0).optional(),
  maxSelections: z.number().int().positive().optional(),
})

const freeTextSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('free_text'),
  maxLength: z.number().int().positive().max(10000).optional(),
  multiline: z.boolean().default(false),
})

const numericSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('numeric'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  integerOnly: z.boolean().default(false),
})

const scaleSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('scale'),
  min: z.number().int(),
  max: z.number().int(),
  step: z.number().int().positive().default(1),
  minLabel: z.string().max(200).optional(),
  maxLabel: z.string().max(200).optional(),
})

const dateSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('date'),
  minDate: isoDateField.optional(),
  maxDate: isoDateField.optional(),
})

const booleanSubFieldSchema = z.object({
  ...subFieldBase,
  type: z.literal('boolean'),
  trueLabel: z.string().max(200).default('Yes'),
  falseLabel: z.string().max(200).default('No'),
})

export const subFieldSchema = z.discriminatedUnion('type', [
  singleSelectSubFieldSchema,
  multiSelectSubFieldSchema,
  freeTextSubFieldSchema,
  numericSubFieldSchema,
  scaleSubFieldSchema,
  dateSubFieldSchema,
  booleanSubFieldSchema,
])

export type CompositeSubField = z.infer<typeof subFieldSchema>

const compositeBase = z.object({
  id: questionIdField,
  prompt: z.string().min(1).max(2000),
  helpText: z.string().max(2000).optional(),
  required: z.boolean().default(true),
  sectionId: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9_]*$/, 'section id must be snake_case starting with a letter'),
  order: z.number().int().min(0),
  showIf: showIfRuleSchema.optional(),
  type: z.literal('composite'),
  subFields: z.array(subFieldSchema).min(2).max(20),
})

export const definitionSchema = compositeBase

export type CompositeQuestion = z.infer<typeof definitionSchema>

export function definitionIssues(def: CompositeQuestion): string[] {
  const issues: string[] = []
  const ids = new Set<string>()
  for (const sub of def.subFields) {
    if (ids.has(sub.id)) issues.push('duplicate sub-field id')
    ids.add(sub.id)
  }
  return issues
}

export function addressablePaths(def: CompositeQuestion): readonly AnswerPath[] {
  const paths: AnswerPath[] = []
  for (const sub of def.subFields) {
    const path = tryParseAnswerPath(`${def.id}.${sub.id}`)
    if (path != null) paths.push(path)
  }
  return paths
}

/** Question id first, then each stored sub-field path. The id is not a stored key. */
export function priorPaths(def: CompositeQuestion): readonly AnswerPath[] {
  const head = tryParseAnswerPath(def.id)
  const stored = addressablePaths(def)
  return head == null ? stored : [head, ...stored]
}

export function subFieldShowIf(
  def: CompositeQuestion,
): { rule: ShowIfRule; attachedPath: AnswerPath }[] {
  const attachments: { rule: ShowIfRule; attachedPath: AnswerPath }[] = []
  for (const sub of def.subFields) {
    if (sub.showIf == null) continue
    const attached = tryParseAnswerPath(`${def.id}.${sub.id}`)
    if (attached == null) continue
    attachments.push({ rule: sub.showIf, attachedPath: attached })
  }
  return attachments
}

export function optionCodesAt(
  def: CompositeQuestion,
  path: string,
): ReadonlySet<string> | undefined {
  for (const sub of def.subFields) {
    if (`${def.id}.${sub.id}` !== path) continue
    if (sub.type === 'single_select' || sub.type === 'multi_select') {
      return new Set(sub.options.map((option) => option.code))
    }
    return undefined
  }
  return undefined
}

export function rebaseShowIfPath(path: string, questionId: string, prefix: string): string {
  if (prefix === questionId) return path
  if (path === questionId || path.startsWith(`${questionId}.`)) {
    return prefix + path.slice(questionId.length)
  }
  return path
}

function rebaseRule(rule: ShowIfRule, questionId: string, prefix: string): ShowIfRule {
  const path = rebaseShowIfPath(rule.path, questionId, prefix)
  if (path === rule.path) return rule
  return { ...rule, path }
}

export function validateCompositeFields(
  def: CompositeQuestion,
  raw: QuestionnaireAnswers,
  prefix: string,
  accepted: QuestionnaireAnswers,
): VisibleAnswerWalk {
  const steps = []
  for (const sub of def.subFields) {
    const path = parseAnswerPath(`${prefix}.${sub.id}`)
    steps.push({
      path,
      showIf: sub.showIf == null ? undefined : rebaseRule(sub.showIf, def.id, prefix),
    })
  }
  return visibleAnswersInOrder(steps, raw, accepted)
}

export function isEmpty(def: CompositeQuestion, answers: unknown): boolean {
  const map =
    answers != null && typeof answers === 'object' && !Array.isArray(answers)
      ? (answers as QuestionnaireAnswers)
      : {}
  return def.subFields.every((sub) =>
    isAnswerValueEmpty(
      Object.hasOwn(map, `${def.id}.${sub.id}`) ? map[`${def.id}.${sub.id}`] : undefined,
    ),
  )
}

/** Identity for a single value. The map form is `validateCompositeFields`. */
export function prune(def: CompositeQuestion, raw: unknown): QuestionnaireAnswers {
  const map =
    raw != null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as QuestionnaireAnswers)
      : {}
  return validateCompositeFields(def, map, def.id, {}).answers
}

export function answerSchema(_def: CompositeQuestion): z.ZodTypeAny {
  return z.never()
}

export function formatAnswer(def: CompositeQuestion, answer: unknown): string {
  if (answer == null || typeof answer !== 'object' || Array.isArray(answer)) {
    return formatDefaultAnswer(answer)
  }
  const map = answer as QuestionnaireAnswers
  const parts: string[] = []
  for (const sub of def.subFields) {
    const key = `${def.id}.${sub.id}`
    if (!Object.hasOwn(map, key)) continue
    parts.push(`${sub.prompt}: ${formatDefaultAnswer(map[key])}`)
  }
  return parts.length === 0 ? '—' : parts.join('; ')
}
