import { z } from 'zod'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema, selectOptionSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('multi_select'),
  options: z.array(selectOptionSchema).min(1),
  minSelections: z.number().int().min(0).optional(),
  maxSelections: z.number().int().positive().optional(),
})

export type MultiSelectQuestion = z.infer<typeof definitionSchema>

export function answerSchema(def: MultiSelectQuestion): z.ZodTypeAny {
  const codes = def.options.map((o) => o.code) as [string, ...string[]]
  let s = z.array(z.enum(codes))
  if (def.minSelections != null) {
    s = s.min(def.minSelections)
  }
  if (def.maxSelections != null) {
    s = s.max(def.maxSelections)
  }
  return s
}

export function isEmpty(_def: MultiSelectQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: MultiSelectQuestion, answer: T): T {
  return answer
}

export function formatAnswer(def: MultiSelectQuestion, answer: unknown): string {
  const labelByCode = new Map(def.options.map((o) => [o.code, o.label]))
  if (Array.isArray(answer)) {
    if (answer.length === 0) return '—'
    return answer.map((code) => labelByCode.get(String(code)) ?? String(code)).join(', ')
  }
  return labelByCode.get(String(answer)) ?? String(answer)
}

export function optionCodes(def: MultiSelectQuestion): ReadonlySet<string> {
  return new Set(def.options.map((o) => o.code))
}
