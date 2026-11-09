import type { RequestHandler } from 'express'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * POSTs that do not persist a business row: simulations, previews, and
 * session lifecycle. Every other mutating `/api` request is investor-home
 * read-only and stakeholder-subtree read-only.
 */
const NON_PERSISTING = [
  /^\/api\/archimedes\/simulate$/,
  /^\/api\/archimedes\/planner\/simulate$/,
  /^\/api\/bullseye\/(?:simulate|preview)$/,
  /^\/api\/arrow-speech-index\/simulate$/,
  /^\/api\/vcp\/plans\/[^/]+\/project$/,
  /^\/api\/me\/active-org$/,
  /^\/api\/me\/impersonate$/,
  /^\/api\/me\/assistant-grant\/disconnect$/,
  /^\/api\/marketing\/support-lists\/preview$/,
  /^\/api\/marketing\/support-lists\/webhook-preview$/,
  /^\/api\/marketing\/support-lists\/[^/]+\/preview$/,
]

export function isNonPersistingMutation(path: string): boolean {
  return NON_PERSISTING.some((pattern) => pattern.test(path))
}

export function createInvestorOriginWriteMiddleware(): RequestHandler {
  return (req, res, next) => {
    if (!MUTATING.has(req.method)) {
      next()
      return
    }
    const path = (req.originalUrl ?? req.url).split('?')[0] ?? ''
    if (isNonPersistingMutation(path)) {
      next()
      return
    }
    if (req.principal == null) {
      next()
      return
    }
    if (!assertOperationalWriteAllowed(req.principal, res)) return
    next()
  }
}
