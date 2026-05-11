import type { FeatureAccessResponse } from '@quiver/types'
import type { FeatureKey } from '@quiver/types'

export function canAccessFeature(
  data: FeatureAccessResponse | null | undefined,
  feature: FeatureKey,
): boolean {
  return data?.features.includes(feature) ?? false
}
