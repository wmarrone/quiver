import type { RoleKey } from '@quiver/types'
import { roleKeysForUser } from '@quiver/types'
import type { Principal } from '../types/principal'

/** Full `Principal` for tests (mirrors `home*` from effective unless overridden). */
export function testPrincipal(
  partial: Partial<Principal> & Pick<Principal, 'userId' | 'orgId'> & { isPracticeGroup?: boolean },
): Principal {
  const orgType = partial.orgType ?? 2
  const isPracticeGroup = partial.isPracticeGroup ?? false
  const isAdmin = partial.isAdmin ?? false
  const isProvider = partial.isProvider ?? false
  const orgSlug = partial.orgSlug ?? 'home'
  const roleKeys =
    partial.roleKeys ??
    (roleKeysForUser(orgType, isPracticeGroup, isAdmin, isProvider) as readonly RoleKey[])
  const effectiveOrgId = partial.effectiveOrgId ?? partial.orgId
  const effectiveOrgSlug = partial.effectiveOrgSlug ?? orgSlug
  const effectiveOrgType = partial.effectiveOrgType ?? orgType
  return {
    userId: partial.userId,
    orgId: partial.orgId,
    orgSlug,
    isAdmin,
    isProvider,
    roleKeys,
    orgType,
    orgIsPracticeGroup: partial.orgIsPracticeGroup ?? isPracticeGroup,
    effectiveOrgId,
    effectiveOrgSlug,
    effectiveOrgType,
    isCrossOrg: partial.isCrossOrg ?? false,
    canAccessPhi: partial.canAccessPhi ?? true,
    stakeholderEntry: partial.stakeholderEntry === true,
    homeUserId: partial.homeUserId ?? partial.userId,
    homeOrgId: partial.homeOrgId ?? partial.orgId,
    homeOrgSlug: partial.homeOrgSlug ?? orgSlug,
    homeOrgType: partial.homeOrgType ?? orgType,
    homeOrgIsPracticeGroup: partial.homeOrgIsPracticeGroup ?? isPracticeGroup,
    homeIsAdmin: partial.homeIsAdmin ?? isAdmin,
    homeIsProvider: partial.homeIsProvider ?? isProvider,
    homeRoleKeys: partial.homeRoleKeys ?? roleKeys,
    actingAsUserId: partial.actingAsUserId ?? null,
    nonclinicalScope: partial.nonclinicalScope ?? { kind: 'unrestricted' },
    authn: partial.authn ?? { method: 'session' },
  }
}
