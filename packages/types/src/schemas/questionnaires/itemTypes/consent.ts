import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { questionBaseSchema, questionIdField } from './shared.js'

export const CONSENT_DECISIONS = ['agree', 'decline'] as const

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('consent'),
  documentKey: questionIdField,
})

export type ConsentQuestion = z.infer<typeof definitionSchema>

export function answerSchema(_def: ConsentQuestion): z.ZodTypeAny {
  return z.enum(CONSENT_DECISIONS)
}

export function isEmpty(def: ConsentQuestion, answer: unknown): boolean {
  if (answer === 'agree') return false
  if (answer === 'decline') return def.required
  return true
}

export function prune<T>(_def: ConsentQuestion, answer: T): T {
  return answer
}

export function addressablePaths(def: ConsentQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function optionCodes(_def: ConsentQuestion): ReadonlySet<string> {
  return new Set(CONSENT_DECISIONS)
}

export function isConsentQuestion(question: { type: string }): question is ConsentQuestion {
  return question.type === 'consent'
}

export function scoringIssue(_def: ConsentQuestion): string {
  return 'consent questions are not scored'
}

export function formatAnswer(_def: ConsentQuestion, answer: unknown): string {
  if (answer === 'agree') return 'I agree'
  if (answer === 'decline') return 'I decline'
  return formatDefaultAnswer(answer)
}
