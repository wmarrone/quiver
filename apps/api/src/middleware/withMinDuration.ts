import { randomInt } from 'node:crypto'
import type { RequestHandler } from 'express'

/** Minimum wall time before `/auth/initiate` responds (timing uniformity, see docs/identity-and-auth-architecture.md §5.1). */
const MIN_INITIATE_MS = 250
/** Extra random delay upper bound (exclusive), in ms. */
const INITIATE_JITTER_MAX_MS = 51

/**
 * Ensures a minimum wall-clock duration (+ jitter) before the response body is sent,
 * giving `/auth/initiate` constant-time behavior. Patches `res.json` once per request.
 */
export function withMinDuration(floorMs: number = MIN_INITIATE_MS): RequestHandler {
  return (_req, res, next) => {
    if (res.headersSent) {
      next()
      return
    }
    const start = Date.now()
    const jitterMs = randomInt(0, INITIATE_JITTER_MAX_MS)
    const origJson = res.json.bind(res) as (body: unknown) => ReturnType<typeof res.json>
    res.json = (body: unknown) => {
      if (res.headersSent) {
        return res
      }
      const wait = Math.max(0, floorMs - (Date.now() - start)) + jitterMs
      if (wait === 0) {
        return origJson(body)
      }
      setTimeout(() => {
        if (!res.headersSent) {
          void origJson(body)
        }
      }, wait)
      return res
    }
    next()
  }
}

export { MIN_INITIATE_MS }
