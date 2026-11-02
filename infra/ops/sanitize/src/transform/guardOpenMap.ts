const SHORT_CODE = /^[A-Za-z0-9_.:-]{1,32}$/
const LONG_DIGITS = /\d{6,}/

export function openMapStringOk(value: string): boolean {
  return SHORT_CODE.test(value) && !LONG_DIGITS.test(value)
}

function keepOpenScalar(value: unknown): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return openMapStringOk(value) ? value : null
  return null
}

export function guardOpenMap(value: unknown): unknown {
  if (value === null) return null
  if (Array.isArray(value) || typeof value !== 'object') return keepOpenScalar(value)
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    out[key] = keepOpenScalar(child)
  }
  return out
}
