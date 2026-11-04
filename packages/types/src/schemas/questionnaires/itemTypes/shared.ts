import { z } from 'zod'
import {
  isReservedPathSegment,
  parseAnswerPath,
  pathForQuestionId,
  tryParseAnswerPath,
  type AnswerPath,
} from '../answerPath.js'

export const questionIdField = z
  .string()
  .min(1, 'question id is required')
  .max(64, 'question id is too long')
  .regex(/^[a-z][a-z0-9_]*$/, 'question id must be snake_case starting with a letter')
  .refine((id) => !isReservedPathSegment(id), 'question id is reserved')

export const answerPathField = z.string().superRefine((value, ctx) => {
  if (tryParseAnswerPath(value) == null) {
    ctx.addIssue({ code: 'custom', message: 'invalid answer path' })
  }
})

export const sectionIdField = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, 'section id must be snake_case starting with a letter')

export const selectOptionSchema = z.object({
  code: z.string().min(1).max(32),
  label: z.string().min(1).max(500),
  allowOther: z.boolean().optional(),
})

export type SelectOption = z.infer<typeof selectOptionSchema>

export function formatSelectAnswer(
  def: { options: readonly SelectOption[] },
  answer: unknown,
): string {
  const labelByCode = new Map(def.options.map((o) => [o.code, o.label]))
  if (Array.isArray(answer)) {
    if (answer.length === 0) return '—'
    return answer.map((code) => labelByCode.get(String(code)) ?? String(code)).join(', ')
  }
  return labelByCode.get(String(answer)) ?? String(answer)
}

export function selectOptionCodes(def: { options: readonly SelectOption[] }): ReadonlySet<string> {
  return new Set(def.options.map((o) => o.code))
}

export function allowOtherIssues(options: readonly SelectOption[]): string[] {
  const flagged = options.filter((option) => option.allowOther === true).length
  return flagged > 1 ? ['at most one option may set allowOther'] : []
}

export function allowOtherCode(options: readonly SelectOption[]): string | undefined {
  return options.find((option) => option.allowOther === true)?.code
}

export function selectAddressablePaths(
  id: string,
  options: readonly SelectOption[],
): readonly AnswerPath[] {
  const base = pathForQuestionId(id)
  if (base.length === 0 || allowOtherCode(options) == null) return base
  return [base[0]!, parseAnswerPath(`${id}.other`)]
}

/** Simple conditional display: show question when a prior answer matches. */
export const showIfRuleSchema = z.discriminatedUnion('operator', [
  z
    .object({
      operator: z.literal('equals'),
      path: answerPathField,
      value: z.union([z.string(), z.number(), z.boolean()]),
    })
    .strict(),
  z
    .object({
      operator: z.literal('not_equals'),
      path: answerPathField,
      value: z.union([z.string(), z.number(), z.boolean()]),
    })
    .strict(),
  z
    .object({
      operator: z.literal('in'),
      path: answerPathField,
      values: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1),
    })
    .strict(),
  z
    .object({
      operator: z.literal('answered'),
      path: answerPathField,
    })
    .strict(),
])

export type ShowIfRule = z.infer<typeof showIfRuleSchema>

export const questionBaseSchema = z.object({
  id: questionIdField,
  prompt: z.string().min(1).max(2000),
  helpText: z.string().max(2000).optional(),
  required: z.boolean().default(true),
  sectionId: sectionIdField,
  order: z.number().int().min(0),
  showIf: showIfRuleSchema.optional(),
})
