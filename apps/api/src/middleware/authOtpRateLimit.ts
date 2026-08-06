import { createHash } from 'node:crypto'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { TypeOrmRateLimitStore } from '../services/rateLimit/TypeOrmRateLimitStore'

function hashEmailKey(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex')
}

const otpStartJsonHandler = (_req: Request, res: Response): void => {
  if (!res.headersSent) {
    res.status(200).json({ otpAttemptId: null as string | null })
  }
}

const otpVerifyJsonHandler = (_req: Request, res: Response): void => {
  if (!res.headersSent) {
    res.status(401).json({ error: 'otp_verify_failed' })
  }
}

/** Per-IP for POST /auth/otp/start — stricter than /auth/initiate. */
export function createAuthOtpStartRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 3,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? '0.0.0.0'),
    handler: otpStartJsonHandler,
  })
}

/** Per-email for POST /auth/otp/start. */
export function createAuthOtpStartRateLimitByEmail(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => {
      const body = req.body as { email?: unknown } | undefined
      const e = body != null && typeof body.email === 'string' ? body.email : ''
      if (e.length > 0) {
        return `otp:em:${hashEmailKey(e)}`
      }
      return `otp:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`
    },
    handler: otpStartJsonHandler,
  })
}

/** Per-IP for POST /auth/otp/verify. */
export function createAuthOtpVerifyRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => `otp-verify:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
    handler: otpVerifyJsonHandler,
  })
}
