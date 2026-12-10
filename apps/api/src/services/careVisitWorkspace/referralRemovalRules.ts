import type {
  CareVisitWorkspaceActor,
  ReferralClearancePolicyMode,
} from './referralClearancePolicy'
import { canActorClearOrCorrectReferral } from './referralClearancePolicy'

export type SharedReferralRemovalErrorCode =
  | 'REFERRAL_REMOVAL_REASON_REQUIRED'
  | 'REFERRAL_ERROR_CORRECTION_LOCKED'
  | 'REFERRAL_CLEARANCE_FORBIDDEN'

export type SharedReferralRemovalRejection = {
  readonly kind: 'rejected'
  readonly status: 400 | 403
  readonly code: SharedReferralRemovalErrorCode
  readonly message: string
}

export function rejectMissingRemovalReason(): SharedReferralRemovalRejection {
  return {
    kind: 'rejected',
    status: 400,
    code: 'REFERRAL_REMOVAL_REASON_REQUIRED',
    message: 'A reason is required when removing a saved medical referral.',
  }
}

export function checkClearanceActorPermission(
  actor: CareVisitWorkspaceActor | undefined,
  policyMode?: ReferralClearancePolicyMode,
): SharedReferralRemovalRejection | null {
  if (actor == null) return null
  if (!canActorClearOrCorrectReferral(actor, policyMode)) {
    return {
      kind: 'rejected',
      status: 403,
      code: 'REFERRAL_CLEARANCE_FORBIDDEN',
      message: 'You do not have permission to clear or remove a medical referral.',
    }
  }
  return null
}

/**
 * Shared server check for `entered_in_error` removal across both `intakeReview` and
 * `resultsOutcome` (Bob #6, QVR-224 FLO224P-7 / QVR-222 T3). Fails closed when a later
 * visit has already taken place or cannot be determined.
 */
export async function checkEnteredInErrorLock(
  getHasLaterVisitTakenPlace: () => Promise<boolean>,
): Promise<SharedReferralRemovalRejection | null> {
  if (await getHasLaterVisitTakenPlace()) {
    return {
      kind: 'rejected',
      status: 400,
      code: 'REFERRAL_ERROR_CORRECTION_LOCKED',
      message:
        'This referral cannot be marked as entered in error because a later visit has already taken place.',
    }
  }
  return null
}
