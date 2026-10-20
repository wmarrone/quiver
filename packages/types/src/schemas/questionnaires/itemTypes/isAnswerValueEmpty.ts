/** Type-blind required-empty check. Show-if `answered` is a different predicate. */
export function isAnswerValueEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string' && value.trim() === '') return true
  if (Array.isArray(value) && value.length === 0) return true
  return false
}
