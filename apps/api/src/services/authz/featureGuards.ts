import type { Request, RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import type { FeatureKey } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import { FeatureAccessResolver } from '../featureAccess/FeatureAccessResolver'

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
