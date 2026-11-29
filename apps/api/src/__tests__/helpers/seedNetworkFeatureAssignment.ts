import { generateSlug, type FeatureKey } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'

export const DEFAULT_IWMS_ASSIGNED_KEYS: readonly FeatureKey[] = [
  'operational.facilities.manage',
  'operational.equipment.manage',
]

/**
 * Seeds active all-practices per-person assignments on a regular Network
 * membership so integration tests exercising IWMS behavior under R7 have the
 * required assignment explicitly in place.
 */
export async function seedNetworkIwmsAssignments(
  dataSource: DataSource,
  userId: number,
  orgId: number,
  featureKeys: readonly FeatureKey[] = DEFAULT_IWMS_ASSIGNED_KEYS,
): Promise<void> {
  const repo = dataSource.getRepository(UserFeatureAssignment)
  const now = new Date()
  for (const featureKey of featureKeys) {
    const existing = await repo.findOne({
      where: { userId, orgId, featureKey },
    })
    if (existing != null && existing.revokedAt == null) continue
    await repo.save(
      repo.create({
        slug: generateSlug(),
        userId,
        orgId,
        featureKey,
        allPractices: true,
        reasonCode: 'role_responsibility',
        note: null,
        grantedByUserId: null,
        grantedAt: now,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )
  }
}
