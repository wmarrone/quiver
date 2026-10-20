import { z } from 'zod'

export const questionIdField = z
  .string()
  .min(1, 'question id is required')
  .max(64, 'question id is too long')
  .regex(/^[a-z][a-z0-9_]*$/, 'question id must be snake_case starting with a letter')

export const sectionIdField = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, 'section id must be snake_case starting with a letter')

export const selectOptionSchema = z.object({
  code: z.string().min(1).max(32),
  label: z.string().min(1).max(500),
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

/** Simple conditional display: show question when a prior answer matches. */
export const showIfRuleSchema = z.discriminatedUnion('operator', [
  z
    .object({
      operator: z.literal('equals'),
      questionId: questionIdField,
      value: z.union([z.string(), z.number(), z.boolean()]),
    })
    .strict(),
  z
    .object({
      operator: z.literal('in'),
      questionId: questionIdField,
      values: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1),
    })
    .strict(),
  z
    .object({
      operator: z.literal('answered'),
      questionId: questionIdField,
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
