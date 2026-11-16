import { z } from 'zod'
import { ANSWER_TOO_LONG_CODE, ANSWER_TOO_LONG_MESSAGE } from '../answerIssue.js'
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

/** Cap for free text, and for specify text, when the question sets no maxLength. */
export const FREE_TEXT_DEFAULT_MAX = 4000

export function answerSchema(def: FreeTextQuestion): z.ZodTypeAny {
  const limit = def.maxLength ?? FREE_TEXT_DEFAULT_MAX
  return z.string().superRefine((value, ctx) => {
    if (value.length > limit) {
      ctx.addIssue({
        code: 'custom',
        message: ANSWER_TOO_LONG_MESSAGE,
        params: { code: ANSWER_TOO_LONG_CODE },
      })
    }
  })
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
