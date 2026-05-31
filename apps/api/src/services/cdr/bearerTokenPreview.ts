/** Ellipsis character (U+2026) between first and last 4 chars of a bearer token. */
export const BEARER_TOKEN_PREVIEW_ELLIPSIS = '\u2026'

/**
 * Builds a non-secret preview of a bearer token: `<first4>…<last4>`.
 * Requires token length >= 16 so the preview does not leak too much.
 */
export function previewBearerToken(token: string): string {
  if (token.length < 16) {
    throw new Error('Bearer token must be at least 16 characters for preview')
  }
  return `${token.slice(0, 4)}${BEARER_TOKEN_PREVIEW_ELLIPSIS}${token.slice(-4)}`
}
