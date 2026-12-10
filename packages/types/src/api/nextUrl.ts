/**
 * Shared post-login `next` URL character guard used by both API (`safeNextUrl.ts`) and Web
 * (`authNextUrl.ts`). Rejects backslashes and ASCII control characters (including tab, LF, CR,
 * NUL, and DEL) before URL parsing.
 */
// eslint-disable-next-line no-control-regex
export const UNSAFE_NEXT_URL_CHARS_RE = /[\\\u0000-\u001f\u007f]/

export function hasUnsafeNextUrlChars(value: string): boolean {
  return UNSAFE_NEXT_URL_CHARS_RE.test(value)
}
