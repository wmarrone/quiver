import {
  formatAnswer,
  formatDefaultAnswer,
  type Question,
  type QuestionnaireAnswers,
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

export function staffAnswerRows(
  question: Question,
  answers: QuestionnaireAnswers,
): StaffAnswerRow[] {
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
