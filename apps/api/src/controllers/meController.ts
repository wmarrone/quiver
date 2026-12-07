import type { RequestHandler } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type {
  FeatureAccessResponse,
  MyOrgsResponse,
  SessionImpersonation,
  SessionPrincipal,
  SessionResponse,
} from '@quiver/types'
import { setActiveOrgRequestSchema } from '@quiver/types'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveEffectiveFeatures } from '../services/featureAccess/resolveEffectiveFeatures'
import { isOperator } from '../services/authz/operatorAccess'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import {
  computeNeedsOrgSelection,
  listActiveMembershipsForUser,
  sessionActiveOrgId,
  setSessionActiveOrgId,
  userHasActiveMembership,
} from '../services/users/UserOrgMembershipService'
import type { Principal } from '../types/principal'
import { parseBody } from '../util/zodBody'
import { readableOpsScope } from '../services/operational/readableOpsScope'
import { sessionFieldsFromNonclinicalScope } from '../services/authz/resolveNonclinicalScope'
import { isCareVisitWorkspaceEnabled } from '../services/careVisitWorkspace/careVisitWorkspaceGate'
import { isPatientIntakeViewEnabled } from '../services/cdr/intake/patientIntakeViewGate'

function principalToSessionPrincipal(
  p: Principal,
  extras: Partial<SessionPrincipal>,
): SessionPrincipal {
  return {
    id: p.userId,
    slug: extras.slug ?? '',
    email: extras.email ?? '',
    firstName: extras.firstName ?? '',
    lastName: extras.lastName ?? '',
    orgId: p.orgId,
    orgSlug: p.orgSlug,
    orgType: p.orgType,
    isAdmin: p.isAdmin,
    isProvider: p.isProvider,
    cognitoSub: extras.cognitoSub ?? null,
    canAccessPhi: p.canAccessPhi,
    homeUserId: p.homeUserId,
    homeOrgId: p.homeOrgId,
    homeOrgType: p.homeOrgType,
    homeIsAdmin: p.homeIsAdmin,
    needsOrgSelection: extras.needsOrgSelection,
    operationalScopeOrgCount: extras.operationalScopeOrgCount,
    isPracticeGroup: extras.isPracticeGroup,
    phiElevated: extras.phiElevated,
    ...sessionFieldsFromNonclinicalScope(p.nonclinicalScope),
  }
}

function saveSession(req: Express.Request): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof req.session.save !== 'function') {
      resolve()
      return
    }
    req.session.save((err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

/**
 * `/api/me` returns the effective principal (SPA shape) and the impersonation block
 * for the banner. Source of truth is `req.principal` (built by the API auth stack)
 * augmented with the actor and effective user emails/slugs/names from the DB.
 */
export function createMeController(dataSource: DataSource): {
  me: RequestHandler
  featureAccess: RequestHandler
  listOrgs: RequestHandler
  setActiveOrg: RequestHandler
} {
  return {
    me: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const userRepo = dataSource.getRepository(User)
      const effective = await userRepo.findOne({ where: { id: p.userId } })
      if (effective == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Session no longer valid')
        return
      }

      let impersonation: SessionImpersonation | null = null
      if (p.actingAsUserId != null) {
        const actor = await userRepo.findOne({ where: { id: p.homeUserId } })
        if (actor != null) {
          impersonation = {
            actorUserId: actor.id,
            actorEmail: actor.email ?? '',
            actingAsUserId: effective.id,
            actingAsEmail: effective.email ?? '',
          }
        }
      }

      const needsOrgSelection =
        p.actingAsUserId == null
          ? await computeNeedsOrgSelection(dataSource, p.userId, sessionActiveOrgId(req))
          : false

      const opsScope = await readableOpsScope(dataSource, p)
      const operationalScopeOrgCount = opsScope?.operationalScopeOrgCount ?? 0

      const effectiveOrg = await dataSource.getRepository(Org).findOne({
        where: { id: p.effectiveOrgId, deactivatedAt: IsNull() },
        select: ['id', 'isPracticeGroup'],
      })
      const isPracticeGroup = effectiveOrg?.isPracticeGroup === true

      const principal: SessionPrincipal = {
        ...principalToSessionPrincipal(p, {
          email: effective.email ?? '',
          firstName: effective.firstName,
          lastName: effective.lastName,
          slug: effective.slug,
          cognitoSub: effective.cognitoSub,
          needsOrgSelection,
          operationalScopeOrgCount,
          isPracticeGroup,
          phiElevated: p.actingAsUserId != null || (isOperator(p) && p.isCrossOrg),
        }),
      }

      const careVisitWorkspaceEnabled = await isCareVisitWorkspaceEnabled(
        dataSource,
        p.effectiveOrgId,
      )
      const patientIntakeViewEnabled = await isPatientIntakeViewEnabled(dataSource)
      const body: SessionResponse = {
        principal,
        impersonation,
        careVisitWorkspaceEnabled,
        patientIntakeViewEnabled,
      }
      res.json(body)
    },

    featureAccess: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const body: FeatureAccessResponse = await resolveEffectiveFeatures(dataSource, p)
      res.json(body)
    },

    listOrgs: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const orgs = await listActiveMembershipsForUser(dataSource, p.userId)
      const body: MyOrgsResponse = { orgs }
      res.json(body)
    },

    setActiveOrg: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const parsed = parseBody(req.body, setActiveOrgRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: parsed.value.orgSlug, deactivatedAt: IsNull() },
      })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      // p.userId is the effective user (impersonation target when acting as).
      const hasMembership = await userHasActiveMembership(dataSource, p.userId, org.id)
      if (!hasMembership) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Forbidden',
          'You do not have an active membership in this organization',
        )
        return
      }
      const previousOrgId = sessionActiveOrgId(req) ?? p.orgId
      setSessionActiveOrgId(req, org.id)
      await saveSession(req)
      await recordAuditEvent(
        { dataSource, request: req, principal: p },
        {
          action: 'ACTIVE_ORG_CHANGED',
          resourceType: 'organization',
          resourceId: org.id,
          details: {
            fromOrgId: previousOrgId,
            fromOrgSlug: p.orgSlug,
            toOrgId: org.id,
            toOrgSlug: org.slug,
          },
        },
      )
      res.status(204).send()
    },
  }
}
