import { z } from 'zod'
import { parseAnswerPath, type AnswerPath } from '../answerPath.js'
import { subFieldSchema, type CompositeQuestion } from './composite.js'
import { formatDefaultAnswer } from './formatDefaultAnswer.js'
import { gridSkipIssues, gridSkipSchema } from './gridCommon.js'
import { isAnswerValueEmpty } from './isAnswerValueEmpty.js'
import { questionBaseSchema, questionIdField, showIfRuleSchema, type ShowIfRule } from './shared.js'

const gridRowSchema = z.object({
  id: questionIdField,
  prompt: z.string().min(1).max(2000),
  showIf: showIfRuleSchema.optional(),
})

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('row_grid'),
  rows: z.array(gridRowSchema).min(1).max(40),
  columns: z.array(subFieldSchema).min(1).max(8),
  skip: gridSkipSchema.optional(),
})

export type RowGridQuestion = z.infer<typeof definitionSchema>

export function rowGridComposite(def: RowGridQuestion): CompositeQuestion {
  return {
    id: def.id,
    type: 'composite',
    prompt: def.prompt,
    required: false,
    sectionId: def.sectionId,
    order: def.order,
    helpText: def.helpText,
    subFields: def.columns,
  }
}

function columnRuleIssues(def: RowGridQuestion): string[] {
  const issues: string[] = []
  def.columns.forEach((column, index) => {
    const rule = column.showIf
    if (rule == null) return
    const segments = rule.path.split('.')
    if (segments.length !== 2 || segments[0] !== def.id) {
      issues.push('column showIf must name an earlier column in this grid')
      return
    }
    const targetIndex = def.columns.findIndex((item) => item.id === segments[1])
    if (targetIndex < 0 || targetIndex >= index) {
      issues.push('column showIf must name an earlier column in this grid')
      return
    }
    const target = def.columns[targetIndex]!
    if (target.type !== 'single_select' && target.type !== 'multi_select') return
    const codes = new Set(target.options.map((option) => option.code))
    if (
      (rule.operator === 'equals' || rule.operator === 'not_equals') &&
      typeof rule.value === 'string' &&
      !codes.has(rule.value)
    ) {
      issues.push('column showIf value is not an option code')
    }
    if (rule.operator === 'in') {
      for (const value of rule.values) {
        if (typeof value === 'string' && !codes.has(value)) {
          issues.push('column showIf value is not an option code')
        }
      }
    }
  })
  return issues
}

export function definitionIssues(def: RowGridQuestion): string[] {
  const issues = [...gridSkipIssues(def.rows, def.skip), ...columnRuleIssues(def)]
  const rowIds = new Set<string>()
  for (const row of def.rows) {
    if (rowIds.has(row.id)) issues.push('duplicate row id')
    rowIds.add(row.id)
  }
  const columnIds = new Set<string>()
  for (const column of def.columns) {
    if (columnIds.has(column.id)) issues.push('duplicate column id')
    columnIds.add(column.id)
  }
  return issues
}

export function addressablePaths(def: RowGridQuestion): readonly AnswerPath[] {
  const paths: AnswerPath[] = []
  if (def.skip?.enabled === true) paths.push(parseAnswerPath(`${def.id}.skip`))
  for (const row of def.rows) {
    for (const column of def.columns) {
      paths.push(parseAnswerPath(`${def.id}.${row.id}.${column.id}`))
    }
  }
  return paths
}

export function priorPaths(def: RowGridQuestion): readonly AnswerPath[] {
  return [parseAnswerPath(def.id), ...addressablePaths(def)]
}

export function subFieldShowIf(
  def: RowGridQuestion,
): { rule: ShowIfRule; attachedPath: AnswerPath }[] {
  const first = def.columns[0]!
  const attachments: { rule: ShowIfRule; attachedPath: AnswerPath }[] = []
  for (const row of def.rows) {
    if (row.showIf == null) continue
    attachments.push({
      rule: row.showIf,
      attachedPath: parseAnswerPath(`${def.id}.${row.id}.${first.id}`),
    })
  }
  return attachments
}

export function optionCodesAt(def: RowGridQuestion, path: string): ReadonlySet<string> | undefined {
  const segments = path.split('.')
  if (segments.length !== 3 || segments[0] !== def.id) return undefined
  const column = def.columns.find((item) => item.id === segments[2])
  if (column == null || (column.type !== 'single_select' && column.type !== 'multi_select')) {
    return undefined
  }
  return new Set(column.options.map((option) => option.code))
}

export function answerSchema(_def: RowGridQuestion): z.ZodTypeAny {
  return z.never()
}

export function isEmpty(_def: RowGridQuestion, answer: unknown): boolean {
  return isAnswerValueEmpty(answer)
}

export function prune<T>(_def: RowGridQuestion, answer: T): T {
  return answer
}

export function formatAnswer(_def: RowGridQuestion, answer: unknown): string {
  return formatDefaultAnswer(answer)
}
