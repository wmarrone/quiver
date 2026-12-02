import {
  NETWORK_ASSIGNED_FEATURE_KEYS,
  isNetworkAssignedFeature,
  type FeatureKey,
} from '@quiver/types'

/**
 * Thin API seam over `@quiver/types` `networkAssigned` metadata.
 * Tests that verify future network-assigned keys (e.g. PHI or portfolio
 * financials) across the real route stack mock only this module while the
 * production catalog in `@quiver/types` stays untouched.
 */
export function isNetworkAssignedCatalogFeature(key: FeatureKey): boolean {
  return isNetworkAssignedFeature(key)
}

export function getNetworkAssignedCatalogFeatureKeys(): readonly FeatureKey[] {
  return NETWORK_ASSIGNED_FEATURE_KEYS
}
