import { z } from 'zod'
import { parseAnswerPath, type AnswerPath } from '../answerPath.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { gridSkipIssues, gridSkipSchema } from './gridCommon.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { pointLabelIssues } from './scalePoints.js'
import { questionBaseSchema, questionIdField, showIfRuleSchema, type ShowIfRule } from './shared.js'

const scaleRowSchema = z.object({
  id: questionIdField,
  prompt: z.string().min(1).max(2000),
  required: z.boolean().default(true),
  showIf: showIfRuleSchema.optional(),
  scaleDefinitionId: questionIdField,
})

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('scale_grid'),
  rows: z.array(scaleRowSchema).min(1).max(40),
  skip: gridSkipSchema.optional(),
})

export type ScaleGridQuestion = z.infer<typeof definitionSchema>

type ScaleDocument = {
  scaleDefinitions?: readonly {
    id: string
    min: number
    max: number
    step: number
    pointLabels: unknown
  }[]
  questions: readonly { type: string; rows?: readonly unknown[] }[]
}

export function scaleDocumentIssues(data: ScaleDocument): string[] {
  const definitions = data.scaleDefinitions ?? []
  const issues: string[] = []
  const ids = new Set<string>()
  for (const definition of definitions) {
    if (ids.has(definition.id)) issues.push('duplicate scale definition id')
    ids.add(definition.id)
    issues.push(
      ...pointLabelIssues(definition.pointLabels, definition.min, definition.max, definition.step),
    )
  }
  for (const question of data.questions) {
    if (question.type !== 'scale_grid') continue
    for (const row of (question.rows ?? []) as readonly { scaleDefinitionId?: string }[]) {
      if (row.scaleDefinitionId == null) continue
      if (!ids.has(row.scaleDefinitionId)) {
        issues.push('scale row names an unknown scale definition')
      }
    }
  }
  return issues
}

export function definitionIssues(def: ScaleGridQuestion): string[] {
  const issues = gridSkipIssues(def.rows, def.skip)
  const ids = new Set<string>()
  for (const row of def.rows) {
    if (ids.has(row.id)) issues.push('duplicate row id')
    ids.add(row.id)
  }
  return issues
}

export function addressablePaths(def: ScaleGridQuestion): readonly AnswerPath[] {
  const paths: AnswerPath[] = []
  if (def.skip?.enabled === true) paths.push(parseAnswerPath(`${def.id}.skip`))
  for (const row of def.rows) paths.push(parseAnswerPath(`${def.id}.${row.id}`))
  return paths
}

export function priorPaths(def: ScaleGridQuestion): readonly AnswerPath[] {
  return [parseAnswerPath(def.id), ...addressablePaths(def)]
}

export function subFieldShowIf(
  def: ScaleGridQuestion,
): { rule: ShowIfRule; attachedPath: AnswerPath }[] {
  const attachments: { rule: ShowIfRule; attachedPath: AnswerPath }[] = []
  for (const row of def.rows) {
    if (row.showIf == null) continue
    attachments.push({
      rule: row.showIf,
      attachedPath: parseAnswerPath(`${def.id}.${row.id}`),
    })
  }
  return attachments
}

export function answerSchema(_def: ScaleGridQuestion): z.ZodTypeAny {
  return z.never()
}

export function isEmpty(_def: ScaleGridQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: ScaleGridQuestion, answer: T): T {
  return answer
}

export function formatAnswer(_def: ScaleGridQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
