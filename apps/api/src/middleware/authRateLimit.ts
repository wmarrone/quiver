import { createHash } from 'node:crypto'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { TypeOrmRateLimitStore } from '../services/rateLimit/TypeOrmRateLimitStore'

function hashEmailKey(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex')
}

const rateLimitJsonHandler = (_req: Request, res: Response): void => {
  if (!res.headersSent) {
    res.status(200).json({ redirectUrl: null })
  }
}

/** High enough that the integration suite cannot share one 127.0.0.1 bucket down to a 200 with redirectUrl null. */
const INTEGRATION_AUTH_INITIATE_MAX = 1000

/**
 * Production ceilings stay in force unless integration tests are explicitly on.
 * Those tests log in from one IP, in parallel, against one MySQL store.
 */
export function authInitiateRateLimitMax(productionMax: number): number {
  return process.env.QUIVER_INTEGRATION_DB === '1' ? INTEGRATION_AUTH_INITIATE_MAX : productionMax
}

/**
 * Per-IP: 5 attempts / 60s. On limit, still 200 with `{ redirectUrl: null }` (no leak).
 */
export function createAuthInitiateRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: authInitiateRateLimitMax(5),
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? '0.0.0.0'),
    handler: rateLimitJsonHandler,
  })
}

/**
 * Per-email: 10 attempts / 60s (hashed, lowercased).
 */
export function createAuthInitiateRateLimitByEmail(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: authInitiateRateLimitMax(10),
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => {
      const body = req.body as { email?: unknown } | undefined
      const e = body != null && typeof body.email === 'string' ? body.email : ''
      if (e.length > 0) {
        return `em:${hashEmailKey(e)}`
      }
      return `ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`
    },
    handler: rateLimitJsonHandler,
  })
}
