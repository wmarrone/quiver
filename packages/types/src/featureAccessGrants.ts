import { FEATURE_KEYS, accessFamilyForFeature, type FeatureKey } from './featureCatalog.js'
import { defaultFeatureEnabled, roleKeysForOrgType } from './featureAccessDefaults.js'
import type { AccessFamilies } from './orgWizard.js'
import type { RoleKey } from './userRoles.js'

export type OrgFeatureGrantRow = {
  roleKey: RoleKey
  featureKey: FeatureKey
  enabled: boolean
}

/**
 * Per-cell grant at org create / apply-template time.
 * `bullseye.simulator` always follows the type template (stays platform).
 * `acquisition.crm` always follows the type template (default off).
 * Admin-family keys follow the template. Other families can be forced off by a wizard preset.
 */
export function grantEnabledFromTemplate(
  role: RoleKey,
  feature: FeatureKey,
  orgType: number,
  families: AccessFamilies | null,
): boolean {
  const fromTemplate = defaultFeatureEnabled(role, feature, orgType)
  if (feature === 'bullseye.simulator' || feature === 'acquisition.crm') {
    return fromTemplate
  }
  if (families == null) {
    return fromTemplate
  }
  const family =
    feature === 'org-admin.locations.manage' ? 'operational' : accessFamilyForFeature(feature)
  if (family === 'admin') {
    return fromTemplate
  }
  if (!families[family]) {
    return false
  }
  return fromTemplate
}

/** Full per-role checklist for one org type (every feature, explicit true/false). */
export function buildOrgGrantRows(
  orgType: number,
  families: AccessFamilies | null = null,
): readonly OrgFeatureGrantRow[] {
  const out: OrgFeatureGrantRow[] = []
  for (const role of roleKeysForOrgType(orgType)) {
    for (const feature of FEATURE_KEYS) {
      out.push({
        roleKey: role,
        featureKey: feature,
        enabled: grantEnabledFromTemplate(role, feature, orgType, families),
      })
    }
  }
  return out
}

/** Platform operators hold every catalog key as a real grant, except default-off keys. */
export function buildPlatformAdminGrantRows(): readonly OrgFeatureGrantRow[] {
  return FEATURE_KEYS.map((featureKey) => ({
    roleKey: 'platform_admin' as const,
    featureKey,
    enabled: featureKey !== 'acquisition.crm',
  }))
}
