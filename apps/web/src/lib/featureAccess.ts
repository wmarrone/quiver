import type { FeatureAccessResponse, FeatureKey } from '@quiver/types'

/** Route-guard capability: `granted` only. */
export function canAccessFeature(
  data: FeatureAccessResponse | null | undefined,
  feature: FeatureKey,
): boolean {
  if (data?.decisions?.[feature] != null) {
    return data.decisions[feature]!.granted
  }
  return data?.features.includes(feature) ?? false
}

/** Nav visibility. Falls back to `features` when `decisions` is absent. */
export function isFeatureNavVisible(
  data: FeatureAccessResponse | null | undefined,
  feature: FeatureKey,
): boolean {
  if (data?.decisions?.[feature] != null) {
    return data.decisions[feature]!.visible
  }
  return data?.features.includes(feature) ?? false
}
