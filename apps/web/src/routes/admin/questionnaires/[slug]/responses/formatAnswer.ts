import {
  formatAnswer as formatRegisteredAnswer,
  formatDefaultAnswer,
  type Question,
} from '@quiver/types'

export function formatAnswer(question: Question | undefined, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (question == null) return formatDefaultAnswer(value)
  return formatRegisteredAnswer(question, value)
}
