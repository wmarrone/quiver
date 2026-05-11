import type { Request, RequestHandler } from 'express'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'

/**
 * Platform operator: signed-in platform org administrator who is **not impersonating**.
 * The only check used for operator tooling (orgs, auth-domains, relationships, internal).
 * Impersonation deliberately clears this so the session behaves as the target user.
 */
export function isOperator(p: Principal): boolean {
  return p.homeIsAdmin && p.homeOrgType === PLATFORM_ORG_TYPE_CODE && p.actingAsUserId == null
}

/**
 * Signed-in platform org administrator regardless of impersonation state.
 * Used by `DELETE /api/me/impersonate` (an operator must be able to stop while impersonating).
 */
export function isPlatformHomeAdmin(p: Principal): boolean {
  return p.homeIsAdmin && p.homeOrgType === PLATFORM_ORG_TYPE_CODE
}

async function logDenial(
  req: Request,
  p: Principal,
  reason: string,
  action: string = 'ACCESS_DENIED',
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
      { action, resourceType: 'authorization', resourceId: p.userId, details: { reason } },
      p,
    )
  }
}

/** Express guard: 403 + audit when the principal is not a non-impersonating platform operator. */
export function requireOperator(): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (!isOperator(p)) {
      await logDenial(req, p, 'operator_required')
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.forbidden,
        'Operator access required',
        'This action requires a platform operator.',
      )
      return
    }
    next()
  }
}
