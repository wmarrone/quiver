import {
  personAssignmentFor,
  personAssignmentMode,
  type FeatureKey,
  type PersonAssignmentDecision,
} from '@quiver/types'

/**
 * API seam over the catalog rule in `@quiver/types`.
 * A test that needs one extra key to behave as person-assigned mocks this module.
 * Production calls `personAssignmentFor`.
 */
export function personAssignmentDecision(
  featureKey: FeatureKey,
  orgType: number,
  isPracticeGroup: boolean,
): PersonAssignmentDecision {
  return personAssignmentFor(featureKey, orgType, isPracticeGroup)
}

export function isNetworkAssignedCatalogFeature(key: FeatureKey): boolean {
  return personAssignmentMode(key) !== 'none'
}
