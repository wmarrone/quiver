import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { TypeOrmRateLimitStore } from '../services/rateLimit/TypeOrmRateLimitStore'

const guestLinkInvalidHandler = (_req: Request, res: Response): void => {
  if (!res.headersSent) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.guestLinkInvalid,
      'Link unavailable',
      'This link is invalid, expired, or no longer available.',
    )
  }
}

export function createGuestClaimRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => `guest-claim:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
    handler: guestLinkInvalidHandler,
  })
}

const guestAttestLimited = (_req: Request, res: Response): void => {
  if (!res.headersSent) {
    sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many signatures', 'Try again shortly.')
  }
}

export function createGuestAttestRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => `guest-attest:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
    handler: guestAttestLimited,
  })
}

export function createGuestVerifyRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => `guest-verify:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
    handler: guestLinkInvalidHandler,
  })
}

/** Runs read and CSV share this bucket. It does not spend the verify budget. */
export function createGuestMarketingReadRateLimitByIp(dataSource: DataSource): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => `guest-marketing-read:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
    handler: guestLinkInvalidHandler,
  })
}
