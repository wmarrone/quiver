import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource, EntityManager } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import type { Principal } from '../../types/principal'
import { visibleOrgIdsForAccessAdmin } from '../featureAccess/accessVisibilityScope'
import { FeatureAccessResolver } from '../featureAccess/FeatureAccessResolver'
import { CrossOrgAccessResolver } from './CrossOrgAccessResolver'

export class SelfActionForbiddenError extends Error {
  override readonly name = 'SelfActionForbiddenError'
  constructor(
    readonly action: 'deactivate' | 'demote' | 'remove_membership',
    message?: string,
  ) {
    super(
      message ??
        (action === 'deactivate'
          ? 'You cannot deactivate your own user account.'
          : 'You cannot demote or remove your own administrator access.'),
    )
  }
}

export class LastPlatformAdminError extends Error {
  override readonly name = 'LastPlatformAdminError'
  constructor() {
    super('Cannot remove, demote, or deactivate the last active Platform administrator.')
  }
}

/**
 * Cross-channel guard (R13): refuses self-deactivation or self-demotion across both
 * browser and assistant sessions. Checks both `userId` and `homeUserId` (impersonation).
 */
export function assertNotSelfDeactivateOrDemote(
  principal: Pick<Principal, 'userId' | 'homeUserId'>,
  targetUserId: number,
  action: 'deactivate' | 'demote' | 'remove_membership',
): void {
  if (targetUserId === principal.userId || targetUserId === principal.homeUserId) {
    throw new SelfActionForbiddenError(action)
  }
}

/**
 * Cross-channel guard (R13): runs inside a transaction with `FOR UPDATE` locking on
 * active Platform admin memberships. Refuses if removing/demoting/deactivating
 * `targetUserId` would leave zero active Platform admins.
 *
 * Customer orgs are intentionally NOT restricted here (R13: removing a customer org's
 * last admin stays allowed and triggers `org_without_admin` on the next status read).
 */
export async function assertNotLastActivePlatformAdmin(
  em: EntityManager,
  targetUserId: number,
): Promise<void> {
  const activePlatformAdmins = await em
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .setLock('pessimistic_write')
    .innerJoin(
      Org,
      'o',
      'o.id = m.org_id AND o.type = :platformType AND o.deactivated_at IS NULL',
      {
        platformType: PLATFORM_ORG_TYPE_CODE,
      },
    )
    .innerJoin(User, 'u', 'u.id = m.user_id AND u.deactivated_at IS NULL')
    .where('m.is_admin = 1')
    .andWhere('m.deactivated_at IS NULL')
    .getMany()

  const targetIsActivePlatformAdmin = activePlatformAdmins.some((m) => m.userId === targetUserId)
  if (!targetIsActivePlatformAdmin) {
    return
  }

  const remainingOtherAdmins = activePlatformAdmins.filter((m) => m.userId !== targetUserId)
  if (remainingOtherAdmins.length === 0) {
    throw new LastPlatformAdminError()
  }
}

/**
 * Cross-channel guard (R13): returns true when `principal` is a platform operator,
 * holds `org-admin.users.manage` directly in `targetOrgId` (reusing QVR-176's
 * `visibleOrgIdsForAccessAdmin`), OR reaches `targetOrgId` with non-stakeholder `'full'`
 * cross-org access from its acting org while holding `org-admin.users.manage` for that
 * target (e.g. a Network admin managing memberships in a portfolio-owned practice).
 */
export async function canAdministerTargetOrg(
  dataSource: DataSource,
  principal: Principal,
  targetOrgId: number,
): Promise<boolean> {
  const allowed = await visibleOrgIdsForAccessAdmin(dataSource, principal)
  if (allowed == null) return true
  if (allowed.includes(targetOrgId)) return true
  const cross = new CrossOrgAccessResolver(dataSource)
  const grants = await cross.resolveAccess(principal.orgId, targetOrgId, {
    isAdmin: principal.isAdmin,
    isPlatformAdmin: false,
  })
  const hasFullWritePath = grants.some(
    (g) => g.accessLevel === 'full' && g.stakeholderOnly === false,
  )
  if (!hasFullWritePath) return false
  const targetPrincipal: Principal = {
    ...principal,
    effectiveOrgId: targetOrgId,
    isCrossOrg: targetOrgId !== principal.orgId,
  }
  const resolver = new FeatureAccessResolver(dataSource, targetPrincipal)
  return resolver.isFeatureEnabled('org-admin.users.manage')
}
