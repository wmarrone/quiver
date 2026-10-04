import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * HMAC-SHA256 of the raw body, base64, optional `sha256=` prefix only.
 * Lengths that differ return false without a constant-time compare.
 * That timing gap is recorded in the webhook decision and is not equalized.
 */
export function noahEsWebhookSignatureMatches(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
): boolean {
  if (header == null) return false
  const presented = header.startsWith('sha256=') ? header.slice('sha256='.length) : header
  if (presented.length === 0 || secret.length === 0) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('base64')
  const left = Buffer.from(presented)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}
