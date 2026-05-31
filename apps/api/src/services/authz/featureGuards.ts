import type { Request, RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { isPlatformStandaloneFeature, type FeatureKey } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import { FeatureAccessResolver } from '../featureAccess/FeatureAccessResolver'
import { isOperator } from './operatorAccess'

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

/** Customer feature gate. Operators (non-impersonating) always fail here by design. */
export function requireFeature(dataSource: DataSource, featureKey: FeatureKey): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    const resolver = new FeatureAccessResolver(dataSource, p)
    if (await resolver.isFeatureEnabled(featureKey)) {
      next()
      return
    }
    await logDenial(req, p, 'AUTHZ_FORBIDDEN', `feature_gate:feature:${featureKey}`)
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'You do not have access to this capability.',
    )
  }
}

/**
 * Like `requireFeature`, but **platform operators** (home platform admin, not impersonating)
 * pass without consulting the resolver for **non-standalone** features (e.g. org-admin) so
 * they can administer customer orgs via `/api/users` and `/api/locations` with `X-Org-Context`.
 * Standalone tools use the normal feature matrix even for operators.
 */
export function requireFeatureOrOperator(
  dataSource: DataSource,
  featureKey: FeatureKey,
): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (isOperator(p) && !isPlatformStandaloneFeature(featureKey)) {
      next()
      return
    }
    await requireFeature(dataSource, featureKey)(req, res, next)
  }
}

/**
 * Pass when the principal has **any** of the listed features, or is a platform operator.
 */
export function requireAnyFeatureOrOperator(
  dataSource: DataSource,
  featureKeys: readonly FeatureKey[],
): RequestHandler {
  return async (req, res, next) => {
    const p = req.principal
    if (p == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (isOperator(p) && !featureKeys.some((k) => isPlatformStandaloneFeature(k))) {
      next()
      return
    }
    const resolver = new FeatureAccessResolver(dataSource, p)
    for (const featureKey of featureKeys) {
      if (await resolver.isFeatureEnabled(featureKey)) {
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
