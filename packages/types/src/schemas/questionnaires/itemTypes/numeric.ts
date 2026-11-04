import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('numeric'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  integerOnly: z.boolean().default(false),
})

export type NumericQuestion = z.infer<typeof definitionSchema>

export function answerSchema(def: NumericQuestion): z.ZodTypeAny {
  let s = z.number()
  if (def.min != null) s = s.min(def.min)
  if (def.max != null) s = s.max(def.max)
  if (def.integerOnly) s = s.int()
  return s
}

export function isEmpty(_def: NumericQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: NumericQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: NumericQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function formatAnswer(_def: NumericQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
