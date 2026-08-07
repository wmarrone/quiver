import { MONEY_CENTS_MAX } from '@quiver/types'

export type ParseDollarsToCentsResult =
  | { ok: true; cents: string | null }
  | { ok: false; message: string }

const DOLLAR_RE = /^(-?)(\d+)(?:\.(\d{1,2}))?$/

/**
 * Form dollar string → integer cents string for the API.
 * Empty/whitespace → null (clear). Rejects >2 decimal places (no float multiply).
 */
export function parseOptionalDollarsToCents(raw: string | undefined): ParseDollarsToCentsResult {
  const t = raw?.trim() ?? ''
  if (t.length === 0) return { ok: true, cents: null }

  const m = DOLLAR_RE.exec(t)
  if (m == null) {
    return {
      ok: false,
      message: 'Enter a dollar amount with at most 2 decimal places',
    }
  }

  const sign = m[1] === '-' ? -1n : 1n
  const whole = m[2]!
  const frac = (m[3] ?? '').padEnd(2, '0')
  let absCents: bigint
  try {
    absCents = BigInt(whole) * 100n + BigInt(frac)
  } catch {
    return { ok: false, message: 'Enter a valid dollar amount' }
  }

  if (absCents > BigInt(MONEY_CENTS_MAX)) {
    return { ok: false, message: 'Amount is too large' }
  }

  const cents = sign * absCents
  return { ok: true, cents: String(cents) }
}

/** Integer cents string → dollar string for number inputs. */
export function centsToDollarsInput(cents: string | null): string {
  if (cents == null) return ''
  let n: bigint
  try {
    n = BigInt(cents)
  } catch {
    return ''
  }
  const negative = n < 0n
  const abs = negative ? -n : n
  const whole = abs / 100n
  const frac = abs % 100n
  const dollars =
    frac === 0n ? String(whole) : `${whole}.${frac.toString().padStart(2, '0').replace(/0+$/, '')}`
  return negative ? `-${dollars}` : dollars
}
