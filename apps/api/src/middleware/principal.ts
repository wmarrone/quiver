import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { User } from '../entities/User'
import { roleKeysForUser } from '@quiver/types'
import type { Principal } from '../types/principal'
import { PROBLEM_TYPES, sendProblem } from './problemJson'

/**
 * After Passport session: reload `User` + `Org` from the DB; attach `req.principal`
 * (see docs/identity-and-auth-architecture.md §4).
 * Responds 401 for missing session, deactivated user, or deactivated org.
 * Impersonation is applied by `createImpersonationMiddleware` (runs after this).
 */
export function createPrincipalMiddleware(dataSource: DataSource): RequestHandler {
  return async (req, res, next) => {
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
    const org = u.org
    if (org == null || org.deactivatedAt != null) {
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Session no longer valid',
        'The organization for this user is missing or has been deactivated.',
      )
      return
    }
    const orgType = org.type
    const roleKeys = roleKeysForUser(orgType, u.isAdmin, u.isProvider)
    const p: Principal = {
      userId: u.id,
      orgId: u.orgId,
      orgSlug: org.slug,
      isAdmin: u.isAdmin,
      isProvider: u.isProvider,
      roleKeys,
      orgType,
      effectiveOrgId: u.orgId,
      effectiveOrgSlug: org.slug,
      effectiveOrgType: orgType,
      isCrossOrg: false,
      canAccessPhi: true,
      homeUserId: u.id,
      homeOrgId: u.orgId,
      homeOrgSlug: org.slug,
      homeOrgType: orgType,
      homeIsAdmin: u.isAdmin,
      homeIsProvider: u.isProvider,
      homeRoleKeys: roleKeys,
      actingAsUserId: null,
    }
    ;(req as Express.Request & { principal: Principal }).principal = p
    next()
  }
}
