import type { Request } from 'express'

/**
 * Client IP from `X-Forwarded-For` (first hop) or `req.ip` or fallback.
 * Used for audit rows, rate limits, and auth.
 */
export function clientIpFromRequest(req: Request): string {
  const xf = req.headers['x-forwarded-for']
  const fromHeader = typeof xf === 'string' ? xf.split(',')[0]?.trim() : null
  return fromHeader && fromHeader.length > 0 ? fromHeader : (req.ip ?? '0.0.0.0')
}
