/** Flat answer map. Keys are `qid`, `qid.sub`, or `qid.row.col`. */
export type QuestionnaireAnswers = Record<string, unknown>

export function ownAnswerKeys(answers: QuestionnaireAnswers): string[] {
  return Object.keys(answers).filter((key) => Object.hasOwn(answers, key))
}

export function answerAt(answers: QuestionnaireAnswers, path: string): unknown {
  return Object.hasOwn(answers, path) ? answers[path] : undefined
}
