import { failResult, okResult, type NormalizeResult } from './types.js'

/** Absolute ceiling for integer USD cents (matches `moneyCentsField`). */
export const MONEY_CENTS_MAX = 99_999_999_999

const DOLLAR_RE = /^(-?)(\d+)(?:\.(\d{1,2}))?$/
const MONEY_CENTS_MAX_BI = BigInt(MONEY_CENTS_MAX)

/**
 * Dollar paste (`$1,234.56`, `1234.56`, `(1234.56)`) → integer cents digit string.
 * Empty/whitespace → `{ ok: true, value: null, changed: false }`.
 * Rejects >2 decimal places (no float multiply).
 */
export function normalizeDollarsToCents(raw: string | null | undefined): NormalizeResult<string> {
  if (raw == null) return { ok: true, value: null, changed: false }
  const original = raw.trim()
  if (original.length === 0) return { ok: true, value: null, changed: false }

  let t = original.replace(/[$,\s]/g, '')
  // Accounting negatives: (123.45)
  if (t.startsWith('(') && t.endsWith(')')) {
    t = `-${t.slice(1, -1)}`
  }

  const m = DOLLAR_RE.exec(t)
  if (m == null) {
    return failResult('Enter a dollar amount with at most 2 decimal places')
  }

  const sign = m[1] === '-' ? -1n : 1n
  const whole = m[2]!
  const frac = (m[3] ?? '').padEnd(2, '0')
  let absCents: bigint
  try {
    absCents = BigInt(whole) * 100n + BigInt(frac)
  } catch {
    return failResult('Enter a valid dollar amount')
  }

  if (absCents > MONEY_CENTS_MAX_BI) {
    return failResult('Amount is too large')
  }

  const cents = String(sign * absCents)
  return okResult(cents, cents !== original)
}
