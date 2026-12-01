import type {
  Question,
  QuestionnaireAnswers,
  QuestionnaireSchema,
  StoredScore,
} from '@quiver/types'

export type QuestionnaireRunnerMode = 'fill' | 'test' | 'preview'

export type QuestionnaireResult = {
  scores: StoredScore[]
}

/** Contract for generic or custom questionnaire renderers (FEAT-26 FR-10). */
export type QuestionnaireRunnerProps = {
  schema: QuestionnaireSchema
  title?: string
  answers: QuestionnaireAnswers
  onChange: (answers: QuestionnaireAnswers) => void
  onSave?: () => void | Promise<void>
  onSubmit?: () => void | Promise<void | QuestionnaireResult>
  result?: QuestionnaireResult | null
  mode?: QuestionnaireRunnerMode
  saving?: boolean
  submitting?: boolean
  errors?: Record<string, string>
  readOnly?: boolean
  consentPresentations?: Record<string, { title: string; summary: string; body: string }>
  signaturePresentations?: Record<
    string,
    Record<string, { title: string; summary: string; body: string }>
  >
  consentCopyText?: string
}

export type QuestionFieldProps = {
  question: Question
  value: unknown
  onChange: (value: unknown) => void
  error?: string
  readOnly?: boolean
  answers?: QuestionnaireAnswers
  onAnswer?: (path: string, value: unknown) => void
  accepted?: QuestionnaireAnswers
  errors?: Record<string, string>
  prefix?: string
  scaleDefinitions?: QuestionnaireSchema['scaleDefinitions']
  onApplyAnswers?: (patch: Record<string, unknown>) => void
  presentation?: {
    title: string
    summary: string
    body: string
    documents?: { title: string; summary: string; body: string }[]
  }
}
