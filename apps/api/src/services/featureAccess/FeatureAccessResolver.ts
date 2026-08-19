import { FEATURE_KEYS, type FeatureKey } from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import type { Principal } from '../../types/principal'

/**
 * Resolves enabled features for a principal from the acting user's own org checklist.
 * Cross-org target rows do not constrain a visitor. Guests do not use this class.
 */
export class FeatureAccessResolver {
  private readonly cache = new Map<string, boolean>()

  constructor(
    private readonly dataSource: DataSource,
    private readonly principal: Principal,
  ) {}

  async getAccess(): Promise<{ features: string[] }> {
    const features: string[] = []
    for (const k of FEATURE_KEYS) {
      if (await this.isFeatureEnabled(k)) {
        features.push(k)
      }
    }
    return { features }
  }

  async isFeatureEnabled(featureKey: FeatureKey): Promise<boolean> {
    const key = `feat:${featureKey}`
    const hit = this.cache.get(key)
    if (hit != null) {
      return hit
    }
    const v = await this.computeFeature(featureKey)
    this.cache.set(key, v)
    return v
  }

  private async computeFeature(featureKey: FeatureKey): Promise<boolean> {
    const orgId = this.principal.orgId
    const rows = await this.dataSource.getRepository(OrgFeatureGrant).find({
      where: {
        orgId,
        featureKey,
        roleKey: In([...this.principal.roleKeys]),
        enabled: true,
      },
    })
    return rows.length > 0
  }
}
