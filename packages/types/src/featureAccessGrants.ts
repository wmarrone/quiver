import { FEATURE_KEYS, accessFamilyForFeature, type FeatureKey } from './featureCatalog.js'
import { defaultFeatureEnabled, roleKeysForOrg } from './featureAccessDefaults.js'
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
 * Admin-family keys follow the template. Other families can be forced off by a wizard preset.
 */
export function grantEnabledFromTemplate(
  role: RoleKey,
  feature: FeatureKey,
  orgType: number,
  families: AccessFamilies | null,
): boolean {
  const fromTemplate = defaultFeatureEnabled(role, feature, orgType)
  if (feature === 'bullseye.simulator') {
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

/** Full per-role checklist for one org (every feature, explicit true/false). */
export function buildOrgGrantRows(
  orgType: number,
  isPracticeGroup: boolean,
  families: AccessFamilies | null = null,
): readonly OrgFeatureGrantRow[] {
  const out: OrgFeatureGrantRow[] = []
  for (const role of roleKeysForOrg(orgType, isPracticeGroup)) {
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

/**
 * Keys platform_admin does **not** inherit automatically (C4).
 * Pilots are granted only via Feature Access.
 */
export const PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS = [
  'marketing.support_lists',
  'cdr.noah-deleted.read',
  'intake.consent',
  'intake.signature',
  'consent.author',
  'consent.approve',
  'consent.withdraw',
] as const satisfies readonly FeatureKey[]

/** Platform operators hold every catalog key as a real grant, except the C4 carve-out. */
export function buildPlatformAdminGrantRows(): readonly OrgFeatureGrantRow[] {
  const excluded = new Set<string>(PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS)
  return FEATURE_KEYS.filter((featureKey) => !excluded.has(featureKey)).map((featureKey) => ({
    roleKey: 'platform_admin' as const,
    featureKey,
    enabled: true,
  }))
}
