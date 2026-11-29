import { roleKeysForUser } from '@quiver/types'
import type { DataSource } from 'typeorm'
import type { User } from '../../entities/User'
import { attachNonclinicalScope } from '../authz/resolveNonclinicalScope'
import { resolveHomeOrgForUser } from '../users/UserOrgMembershipService'
import type { Principal } from '../../types/principal'

export type BuiltPrincipal =
  | { kind: 'ok'; principal: Principal }
  | { kind: 'miss' }
  | { kind: 'no_principal' }

/**
 * Session and assistant Bearer both build the principal here.
 * The outer Bearer request passes no acting org, so the home org is the user's
 * default org. A composed request passes `strict` and the marker org id.
 * Non-strict mode never returns `miss`.
 */
export async function buildPrincipalForUser(
  dataSource: DataSource,
  user: User,
  options?: { activeOrgId?: number; strict?: boolean; orgSlug?: string },
): Promise<BuiltPrincipal> {
  const resolved = await resolveHomeOrgForUser(dataSource, user, options?.activeOrgId, {
    strict: options?.strict,
    orgSlug: options?.orgSlug,
  })
  if (resolved.kind !== 'ok') return resolved
  const home = resolved.home
  const roleKeys = roleKeysForUser(
    home.orgType,
    home.isPracticeGroup,
    home.isAdmin,
    home.isProvider,
  )
  const principal: Principal = {
    userId: user.id,
    orgId: home.orgId,
    orgSlug: home.orgSlug,
    isAdmin: home.isAdmin,
    isProvider: home.isProvider,
    roleKeys,
    orgType: home.orgType,
    orgIsPracticeGroup: home.isPracticeGroup,
    effectiveOrgId: home.orgId,
    effectiveOrgSlug: home.orgSlug,
    effectiveOrgType: home.orgType,
    isCrossOrg: false,
    canAccessPhi: true,
    homeUserId: user.id,
    homeOrgId: home.orgId,
    homeOrgSlug: home.orgSlug,
    homeOrgType: home.orgType,
    homeOrgIsPracticeGroup: home.isPracticeGroup,
    homeIsAdmin: home.isAdmin,
    homeIsProvider: home.isProvider,
    homeRoleKeys: roleKeys,
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
    authn: { method: 'session' },
  }
  await attachNonclinicalScope(dataSource, principal)
  return { kind: 'ok', principal }
}
