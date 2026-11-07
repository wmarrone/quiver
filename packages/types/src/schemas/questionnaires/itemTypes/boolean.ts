import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('boolean'),
  trueLabel: z.string().max(200).default('Yes'),
  falseLabel: z.string().max(200).default('No'),
})

export type BooleanQuestion = z.infer<typeof definitionSchema>

export function answerSchema(_def: BooleanQuestion): z.ZodTypeAny {
  return z.boolean()
}

export function isEmpty(_def: BooleanQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: BooleanQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: BooleanQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function formatAnswer(def: BooleanQuestion, answer: unknown): string {
  if (typeof answer === 'boolean') {
    return answer ? def.trueLabel : def.falseLabel
  }
  return formatDefaultAnswer(answer)
}
