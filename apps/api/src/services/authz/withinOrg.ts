import type { Request, RequestHandler, Response } from 'express'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'

async function logDenial(
  req: Request,
  p: Principal,
  action: string = 'AUTHZ_FORBIDDEN',
  reason: string = 'within_org_policy',
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
      {
        action,
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason },
      },
      p,
    )
  }
}

/**
 * User must be `is_admin` (org admin or platform admin).
 */
export function requireAdmin(): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (!p.isAdmin) {
      await logDenial(req, p)
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.forbidden,
        'Admin role required',
        'This action requires an organization or platform administrator.',
      )
      return
    }
    next()
  }
}

/**
 * Deny when the principal reached the effective org via a stakeholder-only path
 * (`canAccessPhi === false`). Use on PHI-bearing routes; financial rollup routes omit this.
 */
/**
 * Portfolio and holding patient routes call this after scope succeeds.
 * Returns false when the response has already been sent.
 * A stakeholder-reached 403 does not call this, so it writes no denial audit.
 */
export async function enforcePhiAccess(req: Request, res: Response): Promise<boolean> {
  const p = req.principal
  if (p == null) {
    sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
    return false
  }
  if (p.canAccessPhi) return true
  await logDenial(req, p, 'PHI_ACCESS_DENIED', 'phi_restricted_context')
  sendProblem(
    res,
    403,
    PROBLEM_TYPES.phiRestrictedContext,
    'PHI access not available in this organization context',
    'This session cannot access protected health information while viewing this organization. Use financial or aggregate views instead.',
  )
  return false
}

export function requirePhiAccess(): RequestHandler {
  return async (req, res, next) => {
    if (await enforcePhiAccess(req, res)) next()
  }
}

export function requireOrgType(allowed: number | readonly number[]): RequestHandler {
  const set = new Set(
    typeof allowed === 'number' ? [allowed] : (allowed as readonly number[]).slice(),
  )
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (!set.has(p.orgType)) {
      await logDenial(req, p)
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.forbidden,
        'Invalid organization type',
        'This action is not available for your organization type.',
      )
      return
    }
    next()
  }
}
