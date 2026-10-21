import { formatAnswer, formatDefaultAnswer, type Question } from '@quiver/types'

export function formatStaffAnswer(question: Question | undefined, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (question == null) return formatDefaultAnswer(value)
  return formatAnswer(question, value)
}
