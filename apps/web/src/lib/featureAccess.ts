import type { FeatureAccessResponse } from '@quiver/types'
import type { AppKey, FeatureKey } from '@quiver/types'

export function canAccessApp(data: FeatureAccessResponse | null | undefined, app: AppKey): boolean {
  return data?.apps.includes(app) ?? false
}

export function canAccessFeature(
  data: FeatureAccessResponse | null | undefined,
  feature: FeatureKey,
): boolean {
  return data?.features.includes(feature) ?? false
}
