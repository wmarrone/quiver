import { z } from 'zod'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('free_text'),
  maxLength: z.number().int().positive().max(10000).optional(),
  multiline: z.boolean().default(false),
})

export type FreeTextQuestion = z.infer<typeof definitionSchema>

export function answerSchema(def: FreeTextQuestion): z.ZodTypeAny {
  let s = z.string()
  if (def.maxLength != null) {
    s = s.max(def.maxLength)
  }
  return s
}

export function isEmpty(_def: FreeTextQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: FreeTextQuestion, answer: T): T {
  return answer
}

export function formatAnswer(_def: FreeTextQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
