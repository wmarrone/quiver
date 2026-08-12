import type { FeatureKey } from '@quiver/types'

/** Feature keys whose SPA surfaces are PHI-bearing and require `canAccessPhi`. */
export const PHI_FEATURE_KEYS = [
  'cdr.clinical-review.read',
  'bullseye.viewer',
  'bullseye.simulator',
  'guest-workflow-access',
] as const satisfies readonly FeatureKey[]

export function isPhiFeatureKey(key: FeatureKey): boolean {
  return (PHI_FEATURE_KEYS as readonly string[]).includes(key)
}
