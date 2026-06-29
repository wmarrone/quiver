import type { Question, QuestionnaireAnswers, QuestionnaireSchema } from '@quiver/types'

export type QuestionnaireRunnerMode = 'fill' | 'test' | 'preview'

/** Contract for generic or custom questionnaire renderers (FEAT-26 FR-10). */
export type QuestionnaireRunnerProps = {
  schema: QuestionnaireSchema
  title?: string
  answers: QuestionnaireAnswers
  onChange: (answers: QuestionnaireAnswers) => void
  onSave?: () => void | Promise<void>
  onSubmit?: () => void | Promise<void>
  mode?: QuestionnaireRunnerMode
  saving?: boolean
  submitting?: boolean
  errors?: Record<string, string>
  readOnly?: boolean
}

export type QuestionFieldProps = {
  question: Question
  value: unknown
  onChange: (value: unknown) => void
  error?: string
  readOnly?: boolean
}
