import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('free_text'),
  maxLength: z.number().int().positive().max(10000).optional(),
  multiline: z.boolean().default(false),
})

export type FreeTextQuestion = z.infer<typeof definitionSchema>

const FREE_TEXT_DEFAULT_MAX = 4000

export function answerSchema(def: FreeTextQuestion): z.ZodTypeAny {
  const limit = def.maxLength ?? FREE_TEXT_DEFAULT_MAX
  return z.string().max(limit, 'Answer is too long')
}

export function isEmpty(_def: FreeTextQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: FreeTextQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: FreeTextQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function formatAnswer(_def: FreeTextQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
