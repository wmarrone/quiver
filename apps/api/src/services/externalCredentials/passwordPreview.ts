/** Ellipsis character (U+2026) between leading and trailing password chars. */
export const PASSWORD_PREVIEW_ELLIPSIS = '\u2026'

/** Fixed-width mask for passwords shorter than 6 characters (reveals nothing). */
export const PASSWORD_PREVIEW_FULL_MASK = '••••'

/**
 * Builds a non-secret preview of a password.
 * - length &lt; 6: fully masked (`••••`) — reveals nothing including length
 * - length 6–8: … + last 2
 * - length 9–11: first 2 + … + last 2
 * - length 12–15: first 3 + … + last 3
 * - length ≥ 16: first 4 + … + last 4
 */
export function previewPassword(password: string): string {
  const len = password.length
  if (len < 6) {
    return PASSWORD_PREVIEW_FULL_MASK
  }
  if (len <= 8) {
    return `${PASSWORD_PREVIEW_ELLIPSIS}${password.slice(-2)}`
  }
  if (len <= 11) {
    return `${password.slice(0, 2)}${PASSWORD_PREVIEW_ELLIPSIS}${password.slice(-2)}`
  }
  if (len <= 15) {
    return `${password.slice(0, 3)}${PASSWORD_PREVIEW_ELLIPSIS}${password.slice(-3)}`
  }
  return `${password.slice(0, 4)}${PASSWORD_PREVIEW_ELLIPSIS}${password.slice(-4)}`
}
