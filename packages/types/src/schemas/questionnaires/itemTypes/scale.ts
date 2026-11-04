import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('scale'),
  min: z.number().int(),
  max: z.number().int(),
  step: z.number().int().positive().default(1),
  minLabel: z.string().max(200).optional(),
  maxLabel: z.string().max(200).optional(),
})

export type ScaleQuestion = z.infer<typeof definitionSchema>

export function answerSchema(def: ScaleQuestion): z.ZodTypeAny {
  let s = z.number().int().min(def.min).max(def.max)
  if (def.step != null && def.step > 1) {
    s = s.refine((v) => (v - def.min) % def.step === 0, `value must align to step ${def.step}`)
  }
  return s
}

export function isEmpty(_def: ScaleQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: ScaleQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: ScaleQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function formatAnswer(_def: ScaleQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
