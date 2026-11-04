import { z } from 'zod'
import { DUPLICATE_OPTION_CODE, DUPLICATE_OPTION_MESSAGE } from '../answerIssue.js'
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
  return s.superRefine((value, ctx) => {
    if (new Set(value).size !== value.length) {
      ctx.addIssue({
        code: 'custom',
        message: DUPLICATE_OPTION_MESSAGE,
        params: { code: DUPLICATE_OPTION_CODE },
      })
    }
    if (value.length > def.options.length) {
      ctx.addIssue({ code: 'custom', message: 'Invalid answer' })
    }
  })
}

export function isEmpty(_def: MultiSelectQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: MultiSelectQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: MultiSelectQuestion): readonly AnswerPath[] {
  return selectAddressablePaths(def.id, def.options)
}

export function definitionIssues(def: MultiSelectQuestion): string[] {
  return allowOtherIssues(def.options)
}

export function formatAnswer(def: MultiSelectQuestion, answer: unknown): string {
  return formatSelectAnswer(def, answer)
}

export function optionCodes(def: MultiSelectQuestion): ReadonlySet<string> {
  return selectOptionCodes(def)
}
