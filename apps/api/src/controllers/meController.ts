import type { RequestHandler } from 'express'
import { type DataSource } from 'typeorm'
import type {
  FeatureAccessResponse,
  SessionImpersonation,
  SessionPrincipal,
  SessionResponse,
} from '@quiver/types'
import { User } from '../entities/User'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { FeatureAccessResolver } from '../services/featureAccess/FeatureAccessResolver'
import type { Principal } from '../types/principal'

function principalToSessionPrincipal(p: Principal): SessionPrincipal {
  return {
    id: p.userId,
    slug: p.orgSlug,
    email: '',
    firstName: '',
    lastName: '',
    orgId: p.orgId,
    orgType: p.orgType,
    isAdmin: p.isAdmin,
    isProvider: p.isProvider,
    cognitoSub: null,
    canAccessPhi: p.canAccessPhi,
    homeUserId: p.homeUserId,
    homeOrgId: p.homeOrgId,
    homeOrgType: p.homeOrgType,
    homeIsAdmin: p.homeIsAdmin,
  }
}

/**
 * `/api/me` returns the effective principal (SPA shape) and the impersonation block
 * for the banner. Source of truth is `req.principal` (built by the API auth stack)
 * augmented with the actor and effective user emails/slugs/names from the DB.
 */
export function createMeController(dataSource: DataSource): {
  me: RequestHandler
  featureAccess: RequestHandler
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
            actorEmail: actor.email,
            actingAsUserId: effective.id,
            actingAsEmail: effective.email,
          }
        }
      }

      const principal: SessionPrincipal = {
        ...principalToSessionPrincipal(p),
        email: effective.email,
        firstName: effective.firstName,
        lastName: effective.lastName,
        slug: effective.slug,
        cognitoSub: effective.cognitoSub,
      }

      const body: SessionResponse = { principal, impersonation }
      res.json(body)
    },

    featureAccess: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const resolver = new FeatureAccessResolver(dataSource, p)
      const { features } = await resolver.getAccess()
      const body: FeatureAccessResponse = { features }
      res.json(body)
    },
  }
}
