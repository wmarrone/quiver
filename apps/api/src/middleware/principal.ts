import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import type { Principal } from '../types/principal'
import {
  sessionActiveOrgId,
  setSessionActiveOrgId,
} from '../services/users/UserOrgMembershipService'
import { buildPrincipalForUser } from '../services/auth/buildPrincipalForUser'
import { PROBLEM_TYPES, sendProblem } from './problemJson'
import type { AssistantBearerAuthenticator } from './assistantBearer'

/**
 * After Passport session: reload `User` + active home org from the DB; attach `req.principal`
 * (see docs/identity-and-auth-architecture.md §4).
 * Responds 401 for missing session, deactivated user, or deactivated org.
 * Impersonation is applied by `createImpersonationMiddleware` (runs after this).
 */
export function createPrincipalMiddleware(
  dataSource: DataSource,
  bearer?: AssistantBearerAuthenticator,
): RequestHandler {
  return async (req, res, next) => {
    const authorization = req.headers?.authorization
    if (typeof authorization === 'string' && /^Bearer\s/i.test(authorization)) {
      if (bearer == null) {
        sendProblem(
          res,
          401,
          PROBLEM_TYPES.authRequired,
          'Authentication required',
          'A valid session is required to access this resource.',
        )
        return
      }
      await bearer.authenticate(req, res, next, { surface: 'read' })
      return
    }
    if (typeof req.isAuthenticated !== 'function' || !req.isAuthenticated() || !req.user) {
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Authentication required',
        'A valid session is required to access this resource.',
      )
      return
    }
    const sessionUser = req.user
    const userRepo = dataSource.getRepository(User)
    const u = await userRepo.findOne({
      where: { id: sessionUser.id },
      relations: ['org'],
    })
    if (u == null || u.deactivatedAt != null) {
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Session no longer valid',
        'The signed-in user is missing or has been deactivated.',
      )
      return
    }
    // While impersonating, activeOrgId belongs to the target user. Stay non-strict so
    // the actor falls back to their default org, and leave the hat for impersonation.
    const actingAs = (req.session as { actingAsUserId?: number } | null | undefined)?.actingAsUserId
    const isImpersonating = typeof actingAs === 'number' && Number.isFinite(actingAs)
    const requestedActiveOrgId = sessionActiveOrgId(req)
    const built = await buildPrincipalForUser(dataSource, u, {
      activeOrgId: requestedActiveOrgId,
      strict: !isImpersonating && requestedActiveOrgId != null,
    })
    if (built.kind === 'no_principal') {
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Session no longer valid',
        'The organization for this user is missing or has been deactivated.',
      )
      return
    }
    if (built.kind === 'miss') {
      setSessionActiveOrgId(req, null)
      if (typeof req.session.save === 'function') {
        try {
          await new Promise<void>((resolve, reject) => {
            req.session.save((err) => {
              if (err) reject(err)
              else resolve()
            })
          })
        } catch (err) {
          void process.stderr.write(
            `principal: failed to clear stale activeOrgId: ${err instanceof Error ? err.message : String(err)}\n`,
          )
        }
      }
      if (requestedActiveOrgId != null) {
        const cleared = await dataSource.getRepository(Org).findOne({
          where: { id: requestedActiveOrgId },
        })
        await req.audit?.log({
          action: 'ACTIVE_ORG_CHANGED',
          resourceType: 'organization',
          resourceId: requestedActiveOrgId,
          actorUserId: u.id,
          actorOrgId: u.orgId,
          details: {
            fromOrgId: requestedActiveOrgId,
            ...(cleared != null ? { fromOrgSlug: cleared.slug } : {}),
            reason: 'membership_revoked',
          },
        })
      }
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.activeOrgUnavailable,
        'Active organization no longer available',
      )
      return
    }
    const p: Principal = built.principal
    ;(req as Express.Request & { principal: Principal }).principal = p
    next()
  }
}
