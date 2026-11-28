import { In, IsNull, type DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY, roleKeysForUser } from '@quiver/types'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import type { Principal } from '../../types/principal'
import { isOperator } from '../authz/operatorAccess'
import { loadGrantDisplay, subjectIsVisibleToCaller } from '../authz/nonclinicalGrantService'
import { resolveNonclinicalScopeForIdentity } from '../authz/resolveNonclinicalScope'
import { FeatureAccessResolver } from './FeatureAccessResolver'

const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

export function channelFromPrincipal(principal: Principal): 'web' | 'assistant' {
  return principal.authn?.method === 'assistant_bearer' ? 'assistant' : 'web'
}

export function isRegularNetworkOrg(org: Pick<Org, 'type' | 'isPracticeGroup'>): boolean {
  return org.type === NETWORK_ORG_TYPE && org.isPracticeGroup !== true
}

/**
 * Builds a home-org `Principal` for `(user, org, membership)` using the exact same shape
 * as `buildPrincipalForUser`, so access visibility reads evaluate through
 * `resolveEffectiveFeatures` / `FeatureAccessResolver` with zero forked logic.
 */
export function buildPrincipalForMembership(
  user: Pick<User, 'id' | 'orgId'>,
  org: Pick<Org, 'id' | 'slug' | 'type' | 'isPracticeGroup'>,
  membership: Pick<UserOrgMembership, 'isAdmin' | 'isProvider'>,
  opts?: { canAccessPhi?: boolean },
): Principal {
  const roleKeys = roleKeysForUser(
    org.type,
    org.isPracticeGroup,
    membership.isAdmin,
    membership.isProvider,
  )
  return {
    userId: user.id,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: membership.isAdmin,
    isProvider: membership.isProvider,
    roleKeys,
    orgType: org.type,
    orgIsPracticeGroup: org.isPracticeGroup,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
    isCrossOrg: false,
    canAccessPhi: opts?.canAccessPhi ?? true,
    homeUserId: user.id,
    homeOrgId: org.id,
    homeOrgSlug: org.slug,
    homeOrgType: org.type,
    homeOrgIsPracticeGroup: org.isPracticeGroup,
    homeIsAdmin: membership.isAdmin,
    homeIsProvider: membership.isProvider,
    homeRoleKeys: roleKeys,
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
  }
}

/**
 * Returns the org IDs `principal` is allowed to inspect/manage in access visibility &
 * feature assignment endpoints, or `null` when `principal` is a platform operator
 * (unrestricted across all orgs).
 *
 * For non-operator customer admins, returns every active org where the caller holds
 * `org-admin.users.manage` (starting with `principal.effectiveOrgId`, which already
 * passed the route guard, plus any other active membership hat where the caller holds
 * `org-admin.users.manage` per QVR-176 R9a).
 */
export async function visibleOrgIdsForAccessAdmin(
  dataSource: DataSource,
  principal: Principal,
): Promise<number[] | null> {
  if (isOperator(principal)) return null

  const visible = new Set<number>([principal.effectiveOrgId])
  const memberships = await dataSource.getRepository(UserOrgMembership).find({
    where: { userId: principal.userId, deactivatedAt: IsNull() },
  })
  const otherOrgIds = [
    ...new Set(memberships.map((m) => m.orgId).filter((id) => id !== principal.effectiveOrgId)),
  ]
  if (otherOrgIds.length === 0) return [...visible]

  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In(otherOrgIds), deactivatedAt: IsNull() },
  })
  const orgById = new Map(orgs.map((o) => [o.id, o]))

  for (const m of memberships) {
    if (visible.has(m.orgId)) continue
    const org = orgById.get(m.orgId)
    if (org == null) continue
    const hatPrincipal = buildPrincipalForMembership(
      { id: principal.userId, orgId: principal.homeOrgId },
      org,
      m,
      { canAccessPhi: principal.canAccessPhi },
    )
    const resolver = new FeatureAccessResolver(dataSource, hatPrincipal)
    if (await resolver.isFeatureEnabled('org-admin.users.manage')) {
      visible.add(org.id)
    }
  }

  return [...visible]
}

/**
 * Loads a target user visible to `principal`:
 * - Platform operators may inspect any user (including deactivated users for history/review).
 * - Customer org admins may inspect any user with an active membership in any org where
 *   the caller holds `org-admin.users.manage`, provided the user is visible under the
 *   caller's nonclinical scope in at least one shared visible org.
 */
export async function loadVisibleUserForAccessAdmin(
  dataSource: DataSource,
  principal: Principal,
  userSlug: string,
  opts?: { allowDeactivatedForOperator?: boolean },
): Promise<User | null> {
  if (isOperator(principal)) {
    const u = await dataSource.getRepository(User).findOne({
      where: { slug: userSlug },
    })
    if (u == null) return null
    if (opts?.allowDeactivatedForOperator !== true && u.deactivatedAt != null) return null
    return u
  }

  const allowedOrgIds = await visibleOrgIdsForAccessAdmin(dataSource, principal)
  if (allowedOrgIds == null || allowedOrgIds.length === 0) return null

  const u = await dataSource
    .getRepository(User)
    .createQueryBuilder('u')
    .innerJoin(
      UserOrgMembership,
      'm',
      'm.userId = u.id AND m.orgId IN (:...orgIds) AND m.deactivatedAt IS NULL',
      { orgIds: allowedOrgIds },
    )
    .where('u.slug = :slug', { slug: userSlug })
    .getOne()
  if (u == null) return null

  const targetMemberships = await dataSource.getRepository(UserOrgMembership).find({
    where: { userId: u.id, orgId: In(allowedOrgIds), deactivatedAt: IsNull() },
  })
  if (targetMemberships.length === 0) return null

  // Fast path: check visibility in caller's current effective org first.
  if (targetMemberships.some((m) => m.orgId === principal.effectiveOrgId)) {
    const grant = await loadGrantDisplay(dataSource, u.id, principal.effectiveOrgId)
    if (subjectIsVisibleToCaller(principal, grant)) {
      return u
    }
  }

  // Otherwise verify nonclinical visibility in another shared managed org.
  const otherSharedOrgIds = targetMemberships
    .map((m) => m.orgId)
    .filter((id) => id !== principal.effectiveOrgId)
  if (otherSharedOrgIds.length === 0) return null

  const [callerMemberships, sharedOrgs] = await Promise.all([
    dataSource.getRepository(UserOrgMembership).find({
      where: { userId: principal.userId, orgId: In(otherSharedOrgIds), deactivatedAt: IsNull() },
    }),
    dataSource.getRepository(Org).find({
      where: { id: In(otherSharedOrgIds), deactivatedAt: IsNull() },
    }),
  ])
  const orgById = new Map(sharedOrgs.map((o) => [o.id, o]))

  for (const cm of callerMemberships) {
    const org = orgById.get(cm.orgId)
    if (org == null) continue
    const callerScope = await resolveNonclinicalScopeForIdentity(dataSource, {
      userId: principal.userId,
      orgId: org.id,
      orgType: org.type,
      isCrossOrg: false,
      operatorNotImpersonating: false,
    })
    const hatPrincipal: Principal = {
      ...buildPrincipalForMembership(
        { id: principal.userId, orgId: principal.homeOrgId },
        org,
        cm,
        { canAccessPhi: principal.canAccessPhi },
      ),
      nonclinicalScope: callerScope,
    }
    const grant = await loadGrantDisplay(dataSource, u.id, org.id)
    if (subjectIsVisibleToCaller(hatPrincipal, grant)) {
      return u
    }
  }

  return null
}

/**
 * Loads a target org visible to `principal` for access administration / visibility:
 * - Platform operators may inspect any active org.
 * - Customer org admins may inspect any active org where they hold `org-admin.users.manage`.
 */
export async function loadVisibleOrgForAccessAdmin(
  dataSource: DataSource,
  principal: Principal,
  orgSlugOrId: string | number,
): Promise<Org | null> {
  const org = await dataSource.getRepository(Org).findOne({
    where:
      typeof orgSlugOrId === 'number'
        ? { id: orgSlugOrId, deactivatedAt: IsNull() }
        : { slug: orgSlugOrId, deactivatedAt: IsNull() },
  })
  if (org == null) return null
  if (isOperator(principal)) return org
  const allowed = await visibleOrgIdsForAccessAdmin(dataSource, principal)
  if (allowed == null || !allowed.includes(org.id)) {
    return null
  }
  return org
}
