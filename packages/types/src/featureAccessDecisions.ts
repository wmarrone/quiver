import type { FeatureKey } from './featureCatalog.js'

/** Enforcing reasons 403 a route guard. Advisory reasons only hide nav. */
export type FeatureDenyReason =
  | 'not-granted'
  | 'not-assigned'
  | 'practice-not-assigned'
  | 'phi-restricted'
  | 'org-type-not-applicable'
  | 'scope-none'
  | 'no-operational-scope'

export type FeatureDecision = {
  /** Capability. The only field a route guard may read. */
  granted: boolean
  /** Whether nav renders the item. */
  visible: boolean
  reason?: FeatureDenyReason
}

export function isFeatureGranted(decision: FeatureDecision | undefined): boolean {
  return decision?.granted === true
}

export function isFeatureVisible(decision: FeatureDecision | undefined): boolean {
  return decision?.visible === true
}

export const PHI_FEATURE_KEYS = [
  'cdr.clinical-review.read',
  'cdr.noah-deleted.read',
  'bullseye.viewer',
  'bullseye.simulator',
  'guest-workflow-access',
  'intake.consent',
  'intake.signature',
  'consent.withdraw',
  'marketing.support_lists',
] as const satisfies readonly FeatureKey[]

export function isPhiFeatureKey(key: FeatureKey): boolean {
  return (PHI_FEATURE_KEYS as readonly string[]).includes(key)
}

export const ENFORCING_DENY_REASONS: readonly FeatureDenyReason[] = [
  'not-granted',
  'not-assigned',
  'practice-not-assigned',
  'phi-restricted',
  'org-type-not-applicable',
]
