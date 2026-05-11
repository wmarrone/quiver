import type { Request } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { SessionImpersonation, SessionPrincipal, SessionResponse } from '@quiver/types'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { CrossOrgAccessResolver } from '../authz/CrossOrgAccessResolver'

function sessionActingAs(req: Request): number | undefined {
  const s = req.session as { actingAsUserId?: number } | null | undefined
  const v = s?.actingAsUserId
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

/**
 * Builds the SPA `SessionResponse` from Passport `req.user`, optional impersonation session,
 * and optional `X-Org-Context` (mirrors API principal org-context PHI rules).
 */
export async function buildSessionResponseForRequest(
  req: Request,
  dataSource: DataSource,
): Promise<SessionResponse | null> {
  if (typeof req.isAuthenticated !== 'function' || !req.isAuthenticated() || !req.user) {
    return null
  }
  const actor = req.user
  const actorOrg = await dataSource.getRepository(Org).findOne({
    where: { id: actor.orgId, deactivatedAt: IsNull() },
  })
  if (actorOrg == null) {
    return null
  }

  const actorIsPlatformAdmin = actor.isAdmin === true && actorOrg.type === PLATFORM_ORG_TYPE_CODE

  let effective = actor
  let effectiveOrg = actorOrg
  let impersonation: SessionImpersonation | null = null

  const aid = sessionActingAs(req)
  if (aid != null && actorIsPlatformAdmin) {
    const target = await dataSource.getRepository(User).findOne({
      where: { id: aid },
      relations: ['org'],
    })
    if (
      target != null &&
      target.deactivatedAt == null &&
      target.org != null &&
      target.org.deactivatedAt == null &&
      !(target.org.type === PLATFORM_ORG_TYPE_CODE && target.isAdmin)
    ) {
      effective = target
      effectiveOrg = target.org
      impersonation = {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actingAsUserId: target.id,
        actingAsEmail: target.email,
      }
    }
  }

  let canAccessPhi = true
  const rawOrgCtx = req.headers['x-org-context']
  const orgCtxSlug = typeof rawOrgCtx === 'string' ? rawOrgCtx.trim() : ''
  if (orgCtxSlug.length > 0 && orgCtxSlug !== effectiveOrg.slug) {
    const targetCtx = await dataSource.getRepository(Org).findOne({
      where: { slug: orgCtxSlug, deactivatedAt: IsNull() },
    })
    if (targetCtx == null) {
      canAccessPhi = false
    } else {
      const resolver = new CrossOrgAccessResolver(dataSource)
      const isPlat = actorIsPlatformAdmin && impersonation == null
      const grants = await resolver.resolveAccess(effective.orgId, targetCtx.id, {
        isAdmin: effective.isAdmin,
        isPlatformAdmin: isPlat,
      })
      canAccessPhi = grants.length > 0 ? grants[0]!.canAccessPhi : false
    }
  }

  const principal: SessionPrincipal = {
    id: effective.id,
    slug: effective.slug,
    email: effective.email,
    firstName: effective.firstName,
    lastName: effective.lastName,
    orgId: effective.orgId,
    orgType: effectiveOrg.type,
    isAdmin: effective.isAdmin,
    isProvider: effective.isProvider,
    cognitoSub: effective.cognitoSub,
    canAccessPhi,
    homeUserId: actor.id,
    homeOrgId: actor.orgId,
    homeOrgType: actorOrg.type,
    homeIsAdmin: actor.isAdmin,
  }

  return { principal, impersonation }
}
