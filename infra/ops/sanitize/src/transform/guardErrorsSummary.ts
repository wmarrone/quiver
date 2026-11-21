const KEY = /^[A-Za-z0-9_]{1,64}$/
const LONG_DIGITS = /\d{6,}/

export function errorsSummaryKeyOk(key: string): boolean {
  return KEY.test(key) && !LONG_DIGITS.test(key)
}

export function guardErrorsSummary(value: unknown): unknown {
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return null
  if (Array.isArray(value)) return null
  if (typeof value === 'object') return guardErrorsObject(value as Record<string, unknown>)
  return null
}

function guardErrorsObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(obj)) {
    if (!errorsSummaryKeyOk(key)) continue
    out[key] = guardErrorsSummary(child)
  }
  return out
}
