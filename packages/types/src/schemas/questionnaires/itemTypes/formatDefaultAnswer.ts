/** Today's staff fallback for values that are not select or boolean labels. */
export function formatDefaultAnswer(value: unknown): string {
  if (Array.isArray(value)) return value.map((v) => String(v)).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}
