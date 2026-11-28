import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE, roleKeysForUser } from '@quiver/types'
import { User } from '../entities/User'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import { isOperator } from '../services/authz/operatorAccess'
import { attachNonclinicalScope } from '../services/authz/resolveNonclinicalScope'
import {
  resolveHomeOrgForUser,
  sessionActiveOrgId,
} from '../services/users/UserOrgMembershipService'
import type { Principal } from '../types/principal'

function sessionActingAs(req: Express.Request): number | undefined {
  const s = req.session as { actingAsUserId?: number } | null | undefined
  const v = s?.actingAsUserId
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

function clearActingAs(req: Express.Request, cb: () => void): void {
  const s = req.session as { actingAsUserId?: number }
  delete s.actingAsUserId
  if (typeof req.session.save === 'function') {
    req.session.save(() => cb())
  } else {
    cb()
  }
}

type TerminationReason =
  | 'not_operator'
  | 'target_missing'
  | 'target_deactivated'
  | 'target_org_missing'
  | 'target_org_deactivated'
  | 'target_is_operator'

async function terminateImpersonation(
  dataSource: DataSource,
  req: Express.Request,
  principal: Principal,
  targetUserId: number,
  reason: TerminationReason,
): Promise<void> {
  await recordAuditEvent(
    { dataSource, request: req as Parameters<typeof recordAuditEvent>[0]['request'], principal },
    {
      action: 'IMPERSONATION_TERMINATED',
      resourceType: 'user',
      resourceId: targetUserId,
      details: { targetUserId, reason },
    },
  )
}

/**
 * When `session.actingAsUserId` is set and the signed-in user is an operator,
 * rebuilds `req.principal` to the target user (home* stays the actor).
 * Defense-in-depth: if the target is now deactivated or has been promoted to operator,
 * silently terminate impersonation and audit `IMPERSONATION_TERMINATED` so support
 * can see why the session reverted.
 */
export function createImpersonationMiddleware(dataSource: DataSource): RequestHandler {
  return async (req, _res, next) => {
    try {
      const p = (req as Express.Request & { principal?: Principal }).principal
      if (p == null) {
        next()
        return
      }
      if (p.authn?.method === 'assistant_bearer') {
        next()
        return
      }
      const aid = sessionActingAs(req)
      if (aid == null) {
        p.actingAsUserId = null
        next()
        return
      }
      if (!isOperator(p)) {
        await terminateImpersonation(dataSource, req, p, aid, 'not_operator')
        clearActingAs(req, () => next())
        return
      }
      const target = await dataSource.getRepository(User).findOne({
        where: { id: aid },
        relations: ['org'],
      })
      if (target == null) {
        await terminateImpersonation(dataSource, req, p, aid, 'target_missing')
        clearActingAs(req, () => next())
        return
      }
      if (target.deactivatedAt != null) {
        await terminateImpersonation(dataSource, req, p, aid, 'target_deactivated')
        clearActingAs(req, () => next())
        return
      }
      if (target.org == null) {
        await terminateImpersonation(dataSource, req, p, aid, 'target_org_missing')
        clearActingAs(req, () => next())
        return
      }
      const resolved = await resolveHomeOrgForUser(dataSource, target, sessionActiveOrgId(req))
      if (resolved.kind !== 'ok') {
        await terminateImpersonation(dataSource, req, p, aid, 'target_org_deactivated')
        clearActingAs(req, () => next())
        return
      }
      const home = resolved.home
      if (home.orgType === PLATFORM_ORG_TYPE_CODE && home.isAdmin) {
        await terminateImpersonation(dataSource, req, p, aid, 'target_is_operator')
        clearActingAs(req, () => next())
        return
      }
      const rk = roleKeysForUser(home.orgType, home.isPracticeGroup, home.isAdmin, home.isProvider)
      p.userId = target.id
      p.orgId = home.orgId
      p.orgSlug = home.orgSlug
      p.isAdmin = home.isAdmin
      p.isProvider = home.isProvider
      p.roleKeys = rk
      p.orgType = home.orgType
      p.orgIsPracticeGroup = home.isPracticeGroup
      p.effectiveOrgId = home.orgId
      p.effectiveOrgSlug = home.orgSlug
      p.effectiveOrgType = home.orgType
      p.isCrossOrg = false
      // Deliberate break-glass: operators impersonating a user always receive PHI access
      // in the target org (support convenience). Reads are audited via CDR_AUDIT_ACTIONS.*.read
      // / *.list with acting_as_user_id set from the principal — see
      // docs/identity-and-auth-architecture.md §4.2.
      // Presenter mode (AC-81a) does not add a second PHI flag. After this rebuild,
      // requireAnyFeature reads the target's grants and requirePhiAccess reads canAccessPhi
      // (org context may replace it from the target's admission). See
      // tests/integration/carePresenter/carePresenterActAs.integration.test.ts.
      p.canAccessPhi = true
      p.actingAsUserId = target.id
      await attachNonclinicalScope(dataSource, p)
      next()
    } catch (err) {
      next(err as Error)
    }
  }
}
