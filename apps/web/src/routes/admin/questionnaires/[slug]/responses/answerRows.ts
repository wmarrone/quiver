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

export function staffAnswerRows(
  question: Question,
  answers: QuestionnaireAnswers,
  scaleDefinitions: readonly ScaleDefinition[] = [],
): StaffAnswerRow[] {
  if (question.type === 'scale_grid') {
    const rows = [header(question), ...skipRow(question, answers)]
    for (const row of question.rows) {
      const path = `${question.id}.${row.id}`
      if (!Object.hasOwn(answers, path)) continue
      const definition = scaleDefinitions.find((item) => item.id === row.scaleDefinitionId)
      const value = answers[path]
      const label =
        typeof value === 'number' ? ownPointLabel(definition?.pointLabels, value) : undefined
      rows.push({ key: path, prompt: row.prompt, text: label ?? formatDefaultAnswer(value) })
    }
    return rows
  }
  if (question.type === 'row_grid') {
    const rows = [header(question), ...skipRow(question, answers)]
    question.rows.forEach((row) => {
      question.columns.forEach((column, index) => {
        const path = `${question.id}.${row.id}.${column.id}`
        if (!Object.hasOwn(answers, path)) return
        rows.push({
          key: path,
          prompt: `${row.prompt}, ${column.prompt}`,
          text: formatAnswer(
            { ...column, sectionId: question.sectionId, order: index },
            answers[path],
          ),
        })
      })
    })
    return rows
  }
  if (question.type === 'composite') {
    const rows: StaffAnswerRow[] = [{ key: question.id, prompt: question.prompt, text: '—' }]
    question.subFields.forEach((sub, index) => {
      const path = `${question.id}.${sub.id}`
      if (!Object.hasOwn(answers, path)) return
      rows.push({
        key: path,
        prompt: sub.prompt,
        text: formatAnswer(subQuestion(question, index), answers[path]),
      })
    })
    return rows
  }
  const rows: StaffAnswerRow[] = [
    {
      key: question.id,
      prompt: question.prompt,
      text: formatAnswer(question, answers[question.id]),
    },
  ]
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
