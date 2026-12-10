import type { CareVisitWorkspaceCapabilities } from '@quiver/types'

/**
 * Single clearance/correction authorization seam shared by `intakeReview`, `resultsOutcome`,
 * and `GET .../workspace` capabilities (QVR-222 OQ-1, Bob #2, Blackhat R1).
 *
 * Default until Mark rules on OQ-1: `'any_non_impersonating'` (anyone passing workspace guards
 * who is not impersonating). Switching to `'practice_provider_only'` is a one-line constant flip
 * below. Once Mark rules on OQ-1, delete the losing branch and the mode type.
 */
export type ReferralClearancePolicyMode = 'any_non_impersonating' | 'practice_provider_only'

export const ACTIVE_REFERRAL_CLEARANCE_POLICY: ReferralClearancePolicyMode = 'any_non_impersonating'

export interface CareVisitWorkspaceActor {
  readonly homeUserId: number
  readonly homeRoleKeys: readonly string[]
  readonly actingAsUserId: number | null
}

/**
 * Returns `true` when this principal may record medical clearance or mark a referral
 * as entered in error. Always refuses while impersonating (`actingAsUserId !== null`).
 */
export function canActorClearOrCorrectReferral(
  actor: CareVisitWorkspaceActor,
  mode: ReferralClearancePolicyMode = ACTIVE_REFERRAL_CLEARANCE_POLICY,
): boolean {
  if (actor.actingAsUserId !== null) {
    return false
  }
  if (mode === 'practice_provider_only') {
    return actor.homeRoleKeys.includes('practice_provider')
  }
  return true
}

/**
 * Server-computed workspace action capabilities returned on `GET .../workspace` (Bob 12, AC 16).
 * Derived strictly from `canActorClearOrCorrectReferral` so UI hints never drift from server checks.
 */
export function resolveWorkspaceCapabilities(
  actor: CareVisitWorkspaceActor,
  mode: ReferralClearancePolicyMode = ACTIVE_REFERRAL_CLEARANCE_POLICY,
): CareVisitWorkspaceCapabilities {
  const canClear = canActorClearOrCorrectReferral(actor, mode)
  return {
    canRecordReferralHold: true,
    canEditReferralHold: true,
    canMarkIntakeReviewed: true,
    canClearReferralHold: canClear,
    canRemoveReferralInError: canClear,
  }
}
