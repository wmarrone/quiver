import { roleKeysForUser } from '@quiver/types'
import type { DataSource } from 'typeorm'
import type { User } from '../../entities/User'
import { attachNonclinicalScope } from '../authz/resolveNonclinicalScope'
import { resolveHomeOrgForUser } from '../users/UserOrgMembershipService'
import type { Principal } from '../../types/principal'

/**
 * Session and assistant Bearer both build the principal here.
 * Bearer passes no `activeOrgId`, so the home org is the user's default org.
 */
export async function buildPrincipalForUser(
  dataSource: DataSource,
  user: User,
  options?: { activeOrgId?: number },
): Promise<Principal | null> {
  const home = await resolveHomeOrgForUser(dataSource, user, options?.activeOrgId)
  if (home == null) return null
  const roleKeys = roleKeysForUser(home.orgType, home.isAdmin, home.isProvider)
  const principal: Principal = {
    userId: user.id,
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
    homeUserId: user.id,
    homeOrgId: home.orgId,
    homeOrgSlug: home.orgSlug,
    homeOrgType: home.orgType,
    homeIsAdmin: home.isAdmin,
    homeIsProvider: home.isProvider,
    homeRoleKeys: roleKeys,
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
    authn: { method: 'session' },
  }
  await attachNonclinicalScope(dataSource, principal)
  return principal
}
