import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { User } from '../entities/User'
import { roleKeysForUser } from '@quiver/types'
import type { Principal } from '../types/principal'
import {
  resolveHomeOrgForUser,
  sessionActiveOrgId,
  setSessionActiveOrgId,
} from '../services/users/UserOrgMembershipService'
import { attachNonclinicalScope } from '../services/authz/resolveNonclinicalScope'
import { PROBLEM_TYPES, sendProblem } from './problemJson'

/**
 * After Passport session: reload `User` + active home org from the DB; attach `req.principal`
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
    const home = await resolveHomeOrgForUser(dataSource, u, sessionActiveOrgId(req))
    if (home == null) {
      sendProblem(
        res,
        401,
        PROBLEM_TYPES.authRequired,
        'Session no longer valid',
        'The organization for this user is missing or has been deactivated.',
      )
      return
    }
    // While impersonating, activeOrgId belongs to the target user and is applied by
    // impersonation middleware — do not clear it just because the actor lacks that membership.
    const actingAs = (req.session as { actingAsUserId?: number } | null | undefined)?.actingAsUserId
    const isImpersonating = typeof actingAs === 'number' && Number.isFinite(actingAs)
    const requestedActiveOrgId = sessionActiveOrgId(req)
    if (!isImpersonating && requestedActiveOrgId != null && requestedActiveOrgId !== home.orgId) {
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
    }
    const roleKeys = roleKeysForUser(home.orgType, home.isAdmin, home.isProvider)
    const p: Principal = {
      userId: u.id,
      orgId: home.orgId,
      orgSlug: home.orgSlug,
      isAdmin: home.isAdmin,
      isProvider: home.isProvider,
      roleKeys,
      orgType: home.orgType,
      effectiveOrgId: home.orgId,
      effectiveOrgSlug: home.orgSlug,
      effectiveOrgType: home.orgType,
      isCrossOrg: false,
      canAccessPhi: true,
      homeUserId: u.id,
      homeOrgId: home.orgId,
      homeOrgSlug: home.orgSlug,
      homeOrgType: home.orgType,
      homeIsAdmin: home.isAdmin,
      homeIsProvider: home.isProvider,
      homeRoleKeys: roleKeys,
      actingAsUserId: null,
      nonclinicalScope: { kind: 'unrestricted' },
    }
    await attachNonclinicalScope(dataSource, p)
    ;(req as Express.Request & { principal: Principal }).principal = p
    next()
  }
}
