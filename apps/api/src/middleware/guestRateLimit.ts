import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import type { Request, RequestHandler, Response } from 'express'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'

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

export const guestClaimRateLimitByIp: RequestHandler = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `guest-claim:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
  handler: guestLinkInvalidHandler,
})

export const guestVerifyRateLimitByIp: RequestHandler = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `guest-verify:ip:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
  handler: guestLinkInvalidHandler,
})
