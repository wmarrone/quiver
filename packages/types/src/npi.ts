/** Fixed error message returned when an NPI fails validation. Never echoes the submitted value. */
export const NPI_INVALID_MESSAGE = 'NPI is not valid'

/** Length cap checked before any regex or digit scan. */
export const NPI_MAX_INPUT_LENGTH = 32

const NPI_DIGITS_RE = /^[12]\d{9}$/

/**
 * CMS NPI prefix (`80840` = ISO health application identifier `80` + US `840`).
 * Per CMS standard, the 10th digit is a Luhn check digit computed over
 * `"80840" + digits.slice(0, 9)`.
 */
const NPI_LUHN_PREFIX = '80840'

/**
 * Validates a 10-digit US National Provider Identifier (CMS standard):
 * - length cap (<= 32) checked before regex
 * - trimmed string must match 10 digits starting with `1` or `2`
 * - Luhn check digit over `"80840" + first 9 digits` must equal the 10th digit
 *
 * Write-only validation: read paths must never throw on stored values.
 */
export function isValidNpi(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  if (raw.length > NPI_MAX_INPUT_LENGTH) return false
  const trimmed = raw.trim()
  if (!NPI_DIGITS_RE.test(trimmed)) return false

  const payload = NPI_LUHN_PREFIX + trimmed.slice(0, 9)
  let sum = 0
  let doubleNext = true
  for (let i = payload.length - 1; i >= 0; i -= 1) {
    let digit = payload.charCodeAt(i) - 48
    if (doubleNext) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    doubleNext = !doubleNext
  }

  const expectedCheck = (10 - (sum % 10)) % 10
  const actualCheck = trimmed.charCodeAt(9) - 48
  return actualCheck === expectedCheck
}
