import {
  formatAnswer,
  formatDefaultAnswer,
  ownPointLabel,
  type Question,
  type QuestionnaireAnswers,
  type ScaleDefinition,
} from '@quiver/types'

export type StaffAnswerRow = {
  key: string
  prompt: string
  text: string
}

export type StaffAnswerRowsOptions = {
  /**
   * When true, include unanswered leaf/sub/grid rows using `formatMissing`
   * (default `'Not answered'`). Existing admin response views keep the
   * default `false` so skipped/unanswered grid rows remain omitted.
   */
  includeUnanswered?: boolean
  formatMissing?: (path: string) => string
  /**
   * Optional per-path override (for example unverified intake concepts that
   * must display `'Not available'` regardless of answer presence).
   */
  overrideText?: (path: string) => string | undefined
}

function isBlankAnswer(value: unknown): boolean {
  if (value === undefined || value === null) return true
  return typeof value === 'string' && value.trim() === ''
}

function subQuestion(parent: Extract<Question, { type: 'composite' }>, index: number): Question {
  const sub = parent.subFields[index]
  if (sub == null) {
    return parent
  }
  return { ...sub, sectionId: parent.sectionId, order: index }
}

function header(question: Question): StaffAnswerRow {
  return { key: question.id, prompt: question.prompt, text: '—' }
}

function skipRow(
  question: { id: string; skip?: { prompt?: string } },
  answers: QuestionnaireAnswers,
): StaffAnswerRow[] {
  const path = `${question.id}.skip`
  if (!Object.hasOwn(answers, path)) return []
  return [
    {
      key: path,
      prompt: question.skip?.prompt ?? 'Skip',
      text: formatDefaultAnswer(answers[path]),
    },
  ]
}

function missingText(path: string, opts: StaffAnswerRowsOptions | undefined): string {
  return opts?.formatMissing?.(path) ?? 'Not answered'
}

function formatScaleGridCell(
  path: string,
  answers: QuestionnaireAnswers,
  definition: ScaleDefinition | undefined,
  opts: StaffAnswerRowsOptions | undefined,
): string | null {
  const override = opts?.overrideText?.(path)
  if (override !== undefined) return override
  const present = Object.hasOwn(answers, path) && !isBlankAnswer(answers[path])
  if (!present) {
    return opts?.includeUnanswered ? missingText(path, opts) : null
  }
  const value = answers[path]
  const label =
    typeof value === 'number' ? ownPointLabel(definition?.pointLabels, value) : undefined
  return label ?? formatDefaultAnswer(value)
}

function formatQuestionCell(
  question: Question,
  path: string,
  answers: QuestionnaireAnswers,
  opts: StaffAnswerRowsOptions | undefined,
): string | null {
  const override = opts?.overrideText?.(path)
  if (override !== undefined) return override
  const present = Object.hasOwn(answers, path) && !isBlankAnswer(answers[path])
  if (!present) {
    return opts?.includeUnanswered ? missingText(path, opts) : null
  }
  return formatAnswer(question, answers[path])
}

export function staffAnswerRows(
  question: Question,
  answers: QuestionnaireAnswers,
  scaleDefinitions: readonly ScaleDefinition[] = [],
  options?: StaffAnswerRowsOptions,
): StaffAnswerRow[] {
  if (question.type === 'scale_grid') {
    const rows = [header(question), ...skipRow(question, answers)]
    for (const row of question.rows) {
      const path = `${question.id}.${row.id}`
      const definition = scaleDefinitions.find((item) => item.id === row.scaleDefinitionId)
      const text = formatScaleGridCell(path, answers, definition, options)
      if (text == null) continue
      rows.push({ key: path, prompt: row.prompt, text })
    }
    return rows
  }
  if (question.type === 'row_grid') {
    const rows = [header(question), ...skipRow(question, answers)]
    question.rows.forEach((row) => {
      question.columns.forEach((column, index) => {
        const path = `${question.id}.${row.id}.${column.id}`
        const cellQuestion: Question = { ...column, sectionId: question.sectionId, order: index }
        const text = formatQuestionCell(cellQuestion, path, answers, options)
        if (text == null) return
        rows.push({ key: path, prompt: `${row.prompt}, ${column.prompt}`, text })
      })
    })
    return rows
  }
  if (question.type === 'composite') {
    const rows: StaffAnswerRow[] = [{ key: question.id, prompt: question.prompt, text: '—' }]
    question.subFields.forEach((sub, index) => {
      const path = `${question.id}.${sub.id}`
      const text = formatQuestionCell(subQuestion(question, index), path, answers, options)
      if (text == null) return
      rows.push({ key: path, prompt: sub.prompt, text })
    })
    return rows
  }
  const override = options?.overrideText?.(question.id)
  const leafPresent = Object.hasOwn(answers, question.id) && !isBlankAnswer(answers[question.id])
  const leafText =
    override !== undefined
      ? override
      : !leafPresent && options?.includeUnanswered
        ? missingText(question.id, options)
        : formatAnswer(question, answers[question.id])
  const rows: StaffAnswerRow[] = [{ key: question.id, prompt: question.prompt, text: leafText }]
  const otherPath = `${question.id}.other`
  if (Object.hasOwn(answers, otherPath)) {
    rows.push({
      key: otherPath,
      prompt: 'Please specify',
      text: formatDefaultAnswer(answers[otherPath]),
    })
  }
  return rows
}
