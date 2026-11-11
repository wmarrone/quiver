export const ZERO_CENTS = '0'

export class StrictCentsError extends Error {
  constructor() {
    super('cents string is not a safe integer')
    this.name = 'StrictCentsError'
  }
}

/** Base-10 integer text only. A bad value throws. `parseCents` still returns 0. */
export function parseCentsStrict(value: string): number {
  if (!/^-?\d+$/.test(value)) throw new StrictCentsError()
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) throw new StrictCentsError()
  return parsed
}

export function parseCents(value: string | number | null | undefined): number {
  if (value == null || value === '') return 0
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(n) ? n : 0
}

export function centsString(value: number): string {
  if (!Number.isFinite(value)) return ZERO_CENTS
  return String(Math.trunc(value))
}

export function addCents(left: string, right: string): string {
  return centsString(parseCents(left) + parseCents(right))
}
