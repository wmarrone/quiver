import { z } from 'zod'
import type { AnswerPath } from '../answerPath.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import {
  allowOtherIssues,
  formatSelectAnswer,
  questionBaseSchema,
  selectAddressablePaths,
  selectOptionCodes,
  selectOptionSchema,
} from './shared.js'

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

export function addressablePaths(def: SingleSelectQuestion): readonly AnswerPath[] {
  return selectAddressablePaths(def.id, def.options)
}

export function definitionIssues(def: SingleSelectQuestion): string[] {
  return allowOtherIssues(def.options)
}

export function formatAnswer(def: SingleSelectQuestion, answer: unknown): string {
  return formatSelectAnswer(def, answer)
}

export function optionCodes(def: SingleSelectQuestion): ReadonlySet<string> {
  return selectOptionCodes(def)
}
