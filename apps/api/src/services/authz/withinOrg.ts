import type { Request, RequestHandler } from 'express'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'

const platformType = ORG_TYPE_BY_KEY.get('platform')?.code
if (platformType == null) {
  throw new Error('Missing platform org type')
}

function isPlatformAdmin(p: Principal): boolean {
  return p.isAdmin && p.orgType === platformType
}

async function logDenial(
  req: Request,
  p: Principal,
  action: string = 'AUTHZ_FORBIDDEN',
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
      {
        action,
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason: 'within_org_policy' },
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
    const p = (req as Request & { principal?: Principal }).principal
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
 * `is_admin` and home org type `platform` (Plan 01 §3.1).
 */
export function requirePlatformAdmin(): RequestHandler {
  return async (req, res, next) => {
    const p = (req as Request & { principal?: Principal }).principal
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
export function requireOrgType(allowed: number | readonly number[]): RequestHandler {
  const set = new Set(
    typeof allowed === 'number' ? [allowed] : (allowed as readonly number[]).slice(),
  )
  return async (req, res, next) => {
    const p = (req as Request & { principal?: Principal }).principal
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
