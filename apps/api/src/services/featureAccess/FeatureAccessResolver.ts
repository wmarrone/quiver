import {
  APP_KEYS,
  FEATURE_KEYS,
  type AppKey,
  type FeatureKey,
  appKeyForFeature,
} from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { AppDefault } from '../../entities/AppDefault'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { OrgAppOverride } from '../../entities/OrgAppOverride'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'
import { isPlatformAdmin } from '../authz/principalRoles'
import type { Principal } from '../../types/principal'

const ORG_WIDE_ROLE = '*'

/**
 * Resolves enabled apps and features for a principal in their effective organization context.
 * @see docs for precedence (per-org overrides, then defaults).
 */
export class FeatureAccessResolver {
  private readonly cache = new Map<string, boolean>()

  constructor(
    private readonly dataSource: DataSource,
    private readonly principal: Principal,
  ) {}

  async getAccess(): Promise<{ apps: string[]; features: string[] }> {
    if (isPlatformAdmin(this.principal)) {
      return { apps: [...APP_KEYS], features: [...FEATURE_KEYS] }
    }
    const apps: string[] = []
    for (const k of APP_KEYS) {
      if (await this.isAppEnabled(k)) {
        apps.push(k)
      }
    }
    const features: string[] = []
    for (const k of FEATURE_KEYS) {
      if (await this.isFeatureEnabled(k)) {
        features.push(k)
      }
    }
    return { apps, features }
  }

  async isAppEnabled(appKey: AppKey): Promise<boolean> {
    if (isPlatformAdmin(this.principal)) {
      this.cache.set(`app:${appKey}`, true)
      return true
    }
    const key = `app:${appKey}`
    const hit = this.cache.get(key)
    if (hit != null) {
      return hit
    }
    const v = await this.computeApp(appKey)
    this.cache.set(key, v)
    return v
  }

  async isFeatureEnabled(featureKey: FeatureKey): Promise<boolean> {
    if (isPlatformAdmin(this.principal)) {
      this.cache.set(`feat:${featureKey}`, true)
      return true
    }
    const key = `feat:${featureKey}`
    const hit = this.cache.get(key)
    if (hit != null) {
      return hit
    }
    const v = await this.computeFeature(featureKey)
    this.cache.set(key, v)
    return v
  }

  private async computeApp(appKey: AppKey): Promise<boolean> {
    const ovr = await this.dataSource.getRepository(OrgAppOverride).find({
      where: {
        orgId: this.principal.effectiveOrgId,
        appKey,
        roleKey: In([...this.principal.roleKeys, ORG_WIDE_ROLE]),
      },
    })
    const fromOverrides = this.mergeOverrides(
      ovr.map((r) => ({ roleKey: r.roleKey, enabled: r.enabled })),
    )
    if (fromOverrides != null) {
      return fromOverrides
    }

    const defs = await this.dataSource.getRepository(AppDefault).find({
      where: {
        orgType: this.principal.effectiveOrgType,
        appKey,
        roleKey: In([...this.principal.roleKeys]),
        enabled: true,
      },
    })
    return defs.length > 0
  }

  private async computeFeature(featureKey: FeatureKey): Promise<boolean> {
    const parentApp = appKeyForFeature(featureKey)
    if (!(await this.isAppEnabled(parentApp))) {
      return false
    }

    const ovr = await this.dataSource.getRepository(OrgFeatureOverride).find({
      where: {
        orgId: this.principal.effectiveOrgId,
        featureKey,
        roleKey: In([...this.principal.roleKeys, ORG_WIDE_ROLE]),
      },
    })
    const fromOverrides = this.mergeOverrides(
      ovr.map((r) => ({ roleKey: r.roleKey, enabled: r.enabled })),
    )
    if (fromOverrides != null) {
      return fromOverrides
    }

    const defs = await this.dataSource.getRepository(FeatureDefault).find({
      where: {
        orgType: this.principal.effectiveOrgType,
        featureKey,
        roleKey: In([...this.principal.roleKeys]),
        enabled: true,
      },
    })
    return defs.length > 0
  }

  /**
   * Role-specific rows take precedence over `*`. Among role-specific rows, **enabled wins**:
   * any `enabled = true` for an applicable role grants access before denies are considered.
   */
  private mergeOverrides(rows: readonly { roleKey: string; enabled: boolean }[]): boolean | null {
    if (rows.length === 0) {
      return null
    }
    const rkList = this.principal.roleKeys as readonly string[]
    const specific = rows.filter((r) => r.roleKey !== ORG_WIDE_ROLE && rkList.includes(r.roleKey))
    if (specific.some((r) => r.enabled)) {
      return true
    }
    if (specific.some((r) => !r.enabled)) {
      return false
    }
    const wild = rows.find((r) => r.roleKey === ORG_WIDE_ROLE)
    if (wild != null) {
      return wild.enabled
    }
    return null
  }
}
