import { generateSlug, personAssignmentFor, roleKeysForUser } from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserOrgMembership } from '../../entities/UserOrgMembership'

const KEYS = [
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
  'vcp.calculator',
  'vcp.planner',
] as const

/**
 * Gives one member the person rows the role ceiling already allows.
 * Tests use this instead of replaying the financial backfill migration.
 */
export async function grantEligiblePersonFeaturesForTest(
  dataSource: DataSource,
  userId: number,
  orgId: number,
): Promise<void> {
  const org = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
  const membership = await dataSource.getRepository(UserOrgMembership).findOne({
    where: { userId, orgId, deactivatedAt: IsNull() },
  })
  if (org == null || membership == null) return
  const roles = roleKeysForUser(
    org.type,
    org.isPracticeGroup,
    membership.isAdmin,
    membership.isProvider,
  )
  const grants = await dataSource.getRepository(OrgFeatureGrant).find({
    where: grantsFor(orgId, roles),
  })
  const enabled = new Set(grants.filter((row) => row.enabled).map((row) => row.featureKey))
  for (const key of KEYS) {
    const decision = personAssignmentFor(key, org.type, org.isPracticeGroup)
    if (!decision.required || !enabled.has(key)) continue
    const existing = await dataSource.getRepository(UserFeatureAssignment).findOne({
      where: { userId, orgId, featureKey: key, revokedAt: IsNull() },
    })
    if (existing != null) continue
    const row = dataSource.getRepository(UserFeatureAssignment).create({
      slug: generateSlug(),
      userId,
      orgId,
      featureKey: key,
      allPractices: true,
      reasonCode: 'role_responsibility',
      note: null,
      grantedByUserId: null,
      grantedAt: new Date(),
      grantedVia: 'system',
      revokedAt: null,
      revokedByUserId: null,
      revokedVia: null,
    })
    await dataSource.getRepository(UserFeatureAssignment).save(row)
  }
}

/** Every active membership, for fixtures that used to replay the backfill. */
export async function grantEligiblePersonFeaturesForActiveMembers(
  dataSource: DataSource,
): Promise<void> {
  const memberships = await dataSource.getRepository(UserOrgMembership).find({
    where: { deactivatedAt: IsNull() },
    select: ['userId', 'orgId'],
  })
  for (const membership of memberships) {
    await grantEligiblePersonFeaturesForTest(dataSource, membership.userId, membership.orgId)
  }
}

function grantsFor(orgId: number, roles: readonly string[]) {
  return roles.map((roleKey) => ({ orgId, roleKey }))
}
