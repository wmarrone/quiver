import { FEATURE_KEYS, accessFamilyForFeature, type FeatureKey } from './featureCatalog.js'
import { ORG_TYPE_BY_KEY } from './orgTypes.js'
import { isPracticeOrgTypeCode } from './userRoles.js'

const NETWORK_CODE = ORG_TYPE_BY_KEY.get('network')!.code
const SUPPORT_CODE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR_CODE = ORG_TYPE_BY_KEY.get('investor')!.code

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

/** Ownership Network: clinical on (viewer + CDR). Simulator stays platform. */
export const NETWORK_DEFAULT_FAMILIES: AccessFamilies = {
  clinical: true,
  financial: true,
  operational: true,
}

export function defaultAccessFamiliesForScenario(
  scenarioId: OrgCreationScenarioId,
  orgType?: number,
  isPracticeGroup?: boolean,
): AccessFamilies | null {
  if (scenarioId === 'investor' || orgType === INVESTOR_CODE) {
    return null
  }
  if (scenarioId === 'partner_vendor' || orgType === SUPPORT_CODE) {
    return { ...SUPPORT_SERVICE_DEFAULT_FAMILIES }
  }
  if (orgType != null && isPracticeOrgTypeCode(orgType)) {
    return { ...ALL_ACCESS_FAMILIES }
  }
  if (isPracticeGroup === true || scenarioId === 'practice_group') {
    return { ...ALL_ACCESS_FAMILIES }
  }
  if (scenarioId === 'network_region' || orgType === NETWORK_CODE) {
    return { ...NETWORK_DEFAULT_FAMILIES }
  }
  return { ...ALL_ACCESS_FAMILIES }
}

/**
 * Family overlay used when materializing a per-org checklist.
 * `bullseye.simulator` is omitted (always follows the type template).
 * `acquisition.crm` is omitted (default off; never flipped on by a family preset).
 * `org-admin.locations.manage` follows the operational family.
 */
export function featureOverridesForAccessFamilies(
  families: AccessFamilies,
): readonly { featureKey: FeatureKey; enabled: boolean }[] {
  const out: { featureKey: FeatureKey; enabled: boolean }[] = []
  for (const key of FEATURE_KEYS) {
    if (key === 'bullseye.simulator' || key === 'acquisition.crm') {
      continue
    }
    const family =
      key === 'org-admin.locations.manage' ? 'operational' : accessFamilyForFeature(key)
    if (family === 'admin') {
      continue
    }
    out.push({ featureKey: key, enabled: families[family] })
  }
  return out
}
