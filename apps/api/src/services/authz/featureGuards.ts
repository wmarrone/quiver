import type { Request, RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { type FeatureDenyReason, type FeatureKey } from '@quiver/types'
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
  decisionReason?: FeatureDenyReason,
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
      {
        action,
        resourceType: 'authorization',
        resourceId: p.userId,
        details: {
          reason,
          ...(decisionReason != null ? { decisionReason } : {}),
        },
      },
      p,
    )
  }
}

function pickAnyDecisionReason(
  decisions: Record<FeatureKey, { reason?: FeatureDenyReason }> | undefined,
  featureKeys: readonly FeatureKey[],
): FeatureDenyReason | undefined {
  if (decisions == null) return undefined
  const reasons = featureKeys
    .map((k) => decisions[k]?.reason)
    .filter((r): r is FeatureDenyReason => r != null)
  if (reasons.includes('practice-not-assigned')) return 'practice-not-assigned'
  if (reasons.includes('not-assigned')) return 'not-assigned'
  if (reasons.includes('phi-restricted')) return 'phi-restricted'
  return reasons[0]
}

/** Customer feature gate. Reads `granted` only — never `visible`. */
export function requireFeature(dataSource: DataSource, featureKey: FeatureKey): RequestHandler {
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
    const decisionReason = access.decisions?.[featureKey]?.reason
    await logDenial(req, p, 'AUTHZ_FORBIDDEN', `feature_gate:feature:${featureKey}`, decisionReason)
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'You do not have access to this capability.',
      decisionReason != null ? { reason: decisionReason } : undefined,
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
    const decisionReason = pickAnyDecisionReason(access.decisions, featureKeys)
    await logDenial(
      req,
      p,
      'AUTHZ_FORBIDDEN',
      `feature_gate:any:${featureKeys.join(',')}`,
      decisionReason,
    )
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'You do not have access to this capability.',
      decisionReason != null ? { reason: decisionReason } : undefined,
    )
  }
}
