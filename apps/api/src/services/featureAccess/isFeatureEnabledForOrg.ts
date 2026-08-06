import type { FeatureKey } from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { Org } from '../../entities/Org'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'

const ORG_WIDE_ROLE = '*'

/**
 * Resolve whether a feature is enabled for an organization without a principal.
 * Precedence: org-wide (`*`) override → any role-specific override (enabled wins) →
 * any enabled feature_default for the org's type. Used by the guest claim path
 * where there is no staff principal.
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

  const overrides = await dataSource.getRepository(OrgFeatureOverride).find({
    where: { orgId, featureKey },
  })
  if (overrides.length > 0) {
    const specific = overrides.filter((r) => r.roleKey !== ORG_WIDE_ROLE)
    if (specific.some((r) => r.enabled)) return true
    if (specific.some((r) => !r.enabled)) return false
    const wild = overrides.find((r) => r.roleKey === ORG_WIDE_ROLE)
    if (wild != null) return wild.enabled
  }

  const defs = await dataSource.getRepository(FeatureDefault).find({
    where: { orgType: org.type, featureKey, enabled: true },
  })
  return defs.length > 0
}
