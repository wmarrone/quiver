import type { Request, RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { type FeatureKey } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../featureAccess/resolveEffectiveFeatures'

async function logDenial(
  req: Request,
  p: Principal,
  action: string = 'AUTHZ_FORBIDDEN',
  reason: string,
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

export type RequireFeatureOptions = {
  /**
   * When the grant is off, respond 404 so the capability is not advertised.
   * Still `requireFeature` — not a third guard. Default remains 403.
   */
  notFoundWhenDenied?: boolean
}

/** Customer feature gate. Reads `granted` only — never `visible`. */
export function requireFeature(
  dataSource: DataSource,
  featureKey: FeatureKey,
  options?: RequireFeatureOptions,
): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    const access = await resolveEffectiveFeatures(dataSource, p)
    if (isGrantedInAccess(access, featureKey)) {
      next()
      return
    }
    await logDenial(req, p, 'AUTHZ_FORBIDDEN', `feature_gate:feature:${featureKey}`)
    if (options?.notFoundWhenDenied === true) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found', 'This page does not exist.')
      return
    }
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'You do not have access to this capability.',
    )
  }
}

/** Pass when the principal has any of the listed features (`granted` only). */
export function requireAnyFeature(
  dataSource: DataSource,
  featureKeys: readonly FeatureKey[],
): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    const access = await resolveEffectiveFeatures(dataSource, p)
    for (const featureKey of featureKeys) {
      if (isGrantedInAccess(access, featureKey)) {
        next()
        return
      }
    }
    await logDenial(req, p, 'AUTHZ_FORBIDDEN', `feature_gate:any:${featureKeys.join(',')}`)
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'You do not have access to this capability.',
    )
  }
}
