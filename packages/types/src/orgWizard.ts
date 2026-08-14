import { FEATURE_KEYS, accessFamilyForFeature, type FeatureKey } from './featureCatalog.js'

export const ORG_CREATION_SCENARIO_IDS = [
  'owned_clinic',
  'practice_group',
  'network_region',
  'partner_vendor',
  'investor',
  'advanced',
] as const

export type OrgCreationScenarioId = (typeof ORG_CREATION_SCENARIO_IDS)[number]

export const ORG_WIZARD_RELATED_ROLES = [
  'owning_network',
  'member_practice',
  'parent_network',
  'owned_practice',
  'owned_group',
  'stakeholder_target',
  'support_client',
] as const

export type OrgWizardRelatedRole = (typeof ORG_WIZARD_RELATED_ROLES)[number]

export type AccessFamilies = {
  clinical: boolean
  financial: boolean
  operational: boolean
}

export const INVESTOR_ACCESS_FAMILIES: AccessFamilies = {
  clinical: false,
  financial: true,
  operational: false,
}

export const ALL_ACCESS_FAMILIES: AccessFamilies = {
  clinical: true,
  financial: true,
  operational: true,
}

export const SUPPORT_SERVICE_DEFAULT_FAMILIES: AccessFamilies = {
  clinical: false,
  financial: false,
  operational: true,
}

export function defaultAccessFamiliesForScenario(
  scenarioId: OrgCreationScenarioId,
): AccessFamilies | null {
  if (scenarioId === 'investor') {
    return null
  }
  if (scenarioId === 'partner_vendor') {
    return { ...SUPPORT_SERVICE_DEFAULT_FAMILIES }
  }
  return { ...ALL_ACCESS_FAMILIES }
}

/**
 * `*` override rows for wizard-created orgs.
 * Skips `org-admin.users.manage` (type defaults) and `bullseye.simulator` (operator-only).
 * `org-admin.locations.manage` follows the operational family.
 */
export function featureOverridesForAccessFamilies(
  families: AccessFamilies,
): readonly { featureKey: FeatureKey; enabled: boolean }[] {
  const out: { featureKey: FeatureKey; enabled: boolean }[] = []
  for (const key of FEATURE_KEYS) {
    if (key === 'org-admin.users.manage' || key === 'bullseye.simulator') {
      continue
    }
    const family = key === 'org-admin.locations.manage' ? 'operational' : accessFamilyForFeature(key)
    if (family === 'admin') {
      continue
    }
    out.push({ featureKey: key, enabled: families[family] })
  }
  return out
}
