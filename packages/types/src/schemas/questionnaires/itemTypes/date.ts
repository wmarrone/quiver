import { z } from 'zod'
import { isoDateField } from '../../_fields.js'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema } from './shared.js'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('date'),
  minDate: isoDateField.optional(),
  maxDate: isoDateField.optional(),
})

export type DateQuestion = z.infer<typeof definitionSchema>

export function answerSchema(def: DateQuestion): z.ZodTypeAny {
  let s = isoDateField
  if (def.minDate != null) {
    s = s.refine((d) => d >= def.minDate!, 'date is before minimum')
  }
  if (def.maxDate != null) {
    s = s.refine((d) => d <= def.maxDate!, 'date is after maximum')
  }
  return s
}

export function isEmpty(_def: DateQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: DateQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: DateQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function formatAnswer(_def: DateQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
