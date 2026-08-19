import type { FeatureKey } from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'

/**
 * Org-level guest check: the invited org has the feature granted to any role.
 * Guests have no home org and never run through FeatureAccessResolver.
 */
export async function isFeatureEnabledForOrg(
  dataSource: DataSource,
  orgId: number,
  featureKey: FeatureKey,
): Promise<boolean> {
  const org = await dataSource.getRepository(Org).findOne({
    where: { id: orgId, deactivatedAt: IsNull() },
  })
  if (org == null) return false

  const n = await dataSource.getRepository(OrgFeatureGrant).count({
    where: { orgId, featureKey, enabled: true },
  })
  return n > 0
}
