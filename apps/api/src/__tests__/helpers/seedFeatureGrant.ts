import { FEATURE_KEYS, roleKeysForOrg, type FeatureKey } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'

/** Insert an enabled grant for one feature. Expands to every role of the org type. */
export async function enableFeatureForOrg(
  dataSource: DataSource,
  orgId: number,
  featureKey: FeatureKey,
  roleKey?: string,
): Promise<void> {
  const org = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
  const roles =
    roleKey != null ? [roleKey] : [...roleKeysForOrg(org?.type ?? 2, org?.isPracticeGroup ?? false)]
  await dataSource.getRepository(OrgFeatureGrant).save(
    roles.map((role) => {
      const row = new OrgFeatureGrant()
      row.orgId = orgId
      row.roleKey = role
      row.featureKey = featureKey
      row.enabled = true
      return row
    }),
  )
}

export async function seedFullOrgGrants(
  dataSource: DataSource,
  orgId: number,
  orgType: number,
  enabled: Partial<Record<FeatureKey, boolean>>,
  isPracticeGroup = false,
): Promise<void> {
  const rows: OrgFeatureGrant[] = []
  for (const role of roleKeysForOrg(orgType, isPracticeGroup)) {
    for (const feature of FEATURE_KEYS) {
      const row = new OrgFeatureGrant()
      row.orgId = orgId
      row.roleKey = role
      row.featureKey = feature
      row.enabled = enabled[feature] ?? false
      rows.push(row)
    }
  }
  await dataSource.getRepository(OrgFeatureGrant).save(rows)
}
