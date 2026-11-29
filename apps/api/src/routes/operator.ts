import { Router, type Router as ExpressRouter } from 'express'
import {
  createOperatorController,
  type OperatorControllerDeps,
} from '../controllers/operatorController'
import { requireOperator } from '../services/authz/operatorAccess'

/**
 * Platform operator monitoring & directory endpoints (R5–R8).
 * All routes require `requireOperator()` and ZERO routes mount `requirePhiAccess()`.
 * Mounted at `/api/operator` after `/api/operator/background-work` so neither shadows the other.
 */
export function createOperatorRouter(
  deps: OperatorControllerDeps,
): ReturnType<typeof ExpressRouter> {
  const r = Router()
  const c = createOperatorController(deps)
  r.use(requireOperator())
  r.get('/status', c.status)
  r.get('/orgs', c.listOrgs)
  r.get('/orgs/:slug/status', c.orgStatus)
  r.get('/users', c.searchUsers)
  r.get('/security-events/summary', c.securityEventsSummary)
  r.get('/security-events', c.securityEventsList)
  return r
}
