import type { Request, RequestHandler } from 'express'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import { isPlatformAdmin } from './principalRoles'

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
 * `is_admin` and home org type `platform` (see docs/identity-and-auth-architecture.md §6.2).
 */
export function requirePlatformAdmin(): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (!isPlatformAdmin(p)) {
      await logDenial(req, p, 'ACCESS_DENIED')
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.forbidden,
        'Platform administrator required',
        'This action requires a platform administrator.',
      )
      return
    }
    next()
  }
}

/**
 * Home org's `type` must be one of the given org-type codes.
 */
/**
 * Deny when the principal reached the effective org via a stakeholder-only path
 * (`canAccessPhi === false`). Use on PHI-bearing routes; financial rollup routes omit this.
 */
export function requirePhiAccess(): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (p.canAccessPhi) {
      next()
      return
    }
    await logDenial(req, p, 'PHI_ACCESS_DENIED', 'phi_restricted_context')
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.phiRestrictedContext,
      'PHI access not available in this organization context',
      'This session cannot access protected health information while viewing this organization. Use financial or aggregate views instead.',
    )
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
