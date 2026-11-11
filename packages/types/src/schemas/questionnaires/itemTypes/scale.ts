import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema, questionIdField } from './shared.js'
import { ownPointLabel, pointLabelIssues, scaleBoundsIssue } from './scalePoints.js'

export const scaleDefinitionSchema = z.object({
  id: questionIdField,
  min: z.number().int(),
  max: z.number().int(),
  step: z.number().int().positive().default(1),
  pointLabels: z.unknown(),
})

export type ScaleDefinition = z.infer<typeof scaleDefinitionSchema>

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('scale'),
  min: z.number().int(),
  max: z.number().int(),
  step: z.number().int().positive().default(1),
  minLabel: z.string().max(200).optional(),
  maxLabel: z.string().max(200).optional(),
  pointLabels: z.unknown().optional(),
})

export type ScaleQuestion = z.infer<typeof definitionSchema>

export function scaleValueSchema(bounds: {
  min: number
  max: number
  step?: number
}): z.ZodTypeAny {
  let schema = z.number().int().min(bounds.min).max(bounds.max)
  if (bounds.step != null && bounds.step > 1) {
    const step = bounds.step
    schema = schema.refine(
      (value) => (value - bounds.min) % step === 0,
      `value must align to step ${step}`,
    )
  }
  return schema
}

export function answerSchema(def: ScaleQuestion): z.ZodTypeAny {
  return scaleValueSchema(def)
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

export function formatAnswer(def: ScaleQuestion, answer: unknown): string {
  if (typeof answer === 'number' && def.pointLabels != null) {
    const label = ownPointLabel(def.pointLabels, answer)
    if (label != null) return label
  }
  return formatDefaultAnswer(answer)
}

export function definitionIssues(def: ScaleQuestion): string[] {
  const bound = scaleBoundsIssue(def.min, def.max, def.step)
  if (bound != null) return [bound]
  if (def.pointLabels == null) return []
  return pointLabelIssues(def.pointLabels, def.min, def.max, def.step)
}
