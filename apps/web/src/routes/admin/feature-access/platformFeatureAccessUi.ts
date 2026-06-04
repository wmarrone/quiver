import { PLATFORM_ORG_TYPE_CODE, isPlatformStandaloneFeature, type FeatureKey } from '@quiver/types'

/** Defaults matrix columns use `{orgType}:{role}`; overrides use role keys for the selected org. */
export function shouldShowFeatureAccessSwitch(
  featureKey: FeatureKey,
  columnId: string,
  options?: { effectiveOrgType?: number },
): boolean {
  const sep = columnId.indexOf(':')
  const orgType =
    sep >= 0
      ? Number(columnId.slice(0, sep))
      : options?.effectiveOrgType != null
        ? options.effectiveOrgType
        : null

  if (orgType !== PLATFORM_ORG_TYPE_CODE) {
    return true
  }
  return isPlatformStandaloneFeature(featureKey)
}
