import { z } from 'zod'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema, selectOptionSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('single_select'),
  options: z.array(selectOptionSchema).min(1),
})

export type SingleSelectQuestion = z.infer<typeof definitionSchema>

export function answerSchema(def: SingleSelectQuestion): z.ZodTypeAny {
  const codes = def.options.map((o) => o.code) as [string, ...string[]]
  return z.enum(codes)
}

export function isEmpty(_def: SingleSelectQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: SingleSelectQuestion, answer: T): T {
  return answer
}

export function formatAnswer(def: SingleSelectQuestion, answer: unknown): string {
  const labelByCode = new Map(def.options.map((o) => [o.code, o.label]))
  if (Array.isArray(answer)) {
    if (answer.length === 0) return '—'
    return answer.map((code) => labelByCode.get(String(code)) ?? String(code)).join(', ')
  }
  return labelByCode.get(String(answer)) ?? String(answer)
}

export function optionCodes(def: SingleSelectQuestion): ReadonlySet<string> {
  return new Set(def.options.map((o) => o.code))
}
