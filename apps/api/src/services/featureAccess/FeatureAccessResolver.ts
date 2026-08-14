import { FEATURE_KEYS, isPlatformStandaloneFeature, type FeatureKey } from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'
import { isOperator } from '../authz/operatorAccess'
import type { Principal } from '../../types/principal'

const ORG_WIDE_ROLE = '*'

/**
 * Resolves enabled features for a principal.
 * When `isCrossOrg`, defaults and grants come from the acting user's **home** org
 * (`orgId` / `orgType`), not the X-Org-Context target. Target-org overrides are a
 * deny-only kill switch. Do not use Passport `homeOrg*` (that is the operator while
 * impersonating).
 * Operators (platform home, not impersonating) receive only `platformStandalone` features here.
 */
export class FeatureAccessResolver {
  private readonly cache = new Map<string, boolean>()

  constructor(
    private readonly dataSource: DataSource,
    private readonly principal: Principal,
  ) {}

  async getAccess(): Promise<{ features: string[] }> {
    const keys = isOperator(this.principal)
      ? FEATURE_KEYS.filter((k) => isPlatformStandaloneFeature(k))
      : FEATURE_KEYS
    const features: string[] = []
    for (const k of keys) {
      if (await this.isFeatureEnabled(k)) {
        features.push(k)
      }
    }
    return { features }
  }

  async isFeatureEnabled(featureKey: FeatureKey): Promise<boolean> {
    if (isOperator(this.principal) && !isPlatformStandaloneFeature(featureKey)) {
      this.cache.set(`feat:${featureKey}`, false)
      return false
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

  private async computeFeature(featureKey: FeatureKey): Promise<boolean> {
    const crossOrg = this.principal.isCrossOrg
    const overrideOrgId = crossOrg ? this.principal.orgId : this.principal.effectiveOrgId
    const defaultOrgType = crossOrg ? this.principal.orgType : this.principal.effectiveOrgType

    if (crossOrg && this.principal.effectiveOrgId !== this.principal.orgId) {
      const targetOvr = await this.dataSource.getRepository(OrgFeatureOverride).find({
        where: {
          orgId: this.principal.effectiveOrgId,
          featureKey,
          roleKey: In([...this.principal.roleKeys, ORG_WIDE_ROLE]),
        },
      })
      const targetMerged = this.mergeOverrides(
        targetOvr.map((r) => ({ roleKey: r.roleKey, enabled: r.enabled })),
      )
      if (targetMerged === false) {
        return false
      }
    }

    const ovr = await this.dataSource.getRepository(OrgFeatureOverride).find({
      where: {
        orgId: overrideOrgId,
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
        orgType: defaultOrgType,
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
