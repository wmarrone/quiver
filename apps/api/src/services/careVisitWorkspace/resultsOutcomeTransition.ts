import {
  extractIntakeReviewStatus,
  resultsOutcomeSectionSchema,
  type ResultsOutcomeSection,
  type ResultsReferralTransitionAuditValue,
} from '@quiver/types'
import {
  checkClearanceActorPermission,
  checkEnteredInErrorLock,
  rejectMissingRemovalReason,
} from './referralRemovalRules'
import type {
  SectionTransitionContext,
  SectionTransitionDecision,
} from './sectionTransitionRegistry'

/** Single source of truth: derived from `@quiver/types` `REFERRAL_TRANSITION_AUDIT_VALUES` (Bob #6). */
export type CareWorkspaceReferralTransition = ResultsReferralTransitionAuditValue

export type ResultsOutcomeTransitionCode =
  | 'REFERRAL_REMOVAL_REASON_REQUIRED'
  | 'REFERRAL_ERROR_CORRECTION_LOCKED'
  | 'REFERRAL_CLEARANCE_FORBIDDEN'
  | 'INVALID_SECTION_PAYLOAD'

export interface ResultsOutcomeTransitionInput {
  previousRaw: unknown | null
  otherSectionsRaw?: SectionTransitionContext['otherSectionsRaw']
  nextPayload: unknown
  actor?: SectionTransitionContext['actor']
  clearancePolicyMode?: SectionTransitionContext['clearancePolicyMode']
  getHasLaterVisitTakenPlace: () => Promise<boolean>
  getActivePriorHoldVisitSlug: () => Promise<string | null>
}

function parsePreviousResultsOutcome(raw: unknown | null): ResultsOutcomeSection | null {
  if (raw == null) return null
  const parsed = resultsOutcomeSectionSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

async function validateReferralRemoval(
  next: ResultsOutcomeSection,
  input: ResultsOutcomeTransitionInput,
): Promise<SectionTransitionDecision> {
  if (next.referralRemovedReason == null) {
    return rejectMissingRemovalReason()
  }
  const forbidden = checkClearanceActorPermission(input.actor, input.clearancePolicyMode)
  if (forbidden != null) return forbidden

  if (next.referralRemovedReason === 'entered_in_error') {
    const locked = await checkEnteredInErrorLock(input.getHasLaterVisitTakenPlace)
    if (locked != null) return locked
    return { kind: 'ok', referralTransition: 'removed_entered_in_error' }
  }
  const priorHoldSlug = await input.getActivePriorHoldVisitSlug()
  return {
    kind: 'ok',
    referralTransition: 'cleared_medical_clearance',
    ...(priorHoldSlug != null ? { clearedPriorHoldVisitSlug: priorHoldSlug } : {}),
  }
}

/**
 * Atomic server-side transition validator for `resultsOutcome` (QVR-224: FLO224P-7, FLO224P-7a,
 * Bob d8047d9a #1, BH224P-4). Runs inside `upsertSectionAtomic` against the committed previous row.
 */
export async function validateResultsOutcomeTransition(
  input: ResultsOutcomeTransitionInput,
): Promise<SectionTransitionDecision> {
  const nextParsed = resultsOutcomeSectionSchema.safeParse(input.nextPayload)
  if (!nextParsed.success) {
    return { kind: 'ok' }
  }
  const next = nextParsed.data
  const prev = parsePreviousResultsOutcome(input.previousRaw)

  if (prev?.outcome === 'medicalReferral' && next.outcome !== 'medicalReferral') {
    return validateReferralRemoval(next, input)
  }

  // Bob d8047d9a #1: a saved removal/clearance reason survives later edits unless outcome returns to medicalReferral.
  if (prev?.referralRemovedReason != null && next.outcome !== 'medicalReferral') {
    if (next.referralRemovedReason !== prev.referralRemovedReason) {
      return {
        kind: 'rejected',
        status: 400,
        code: 'INVALID_SECTION_PAYLOAD',
        message:
          'A recorded referral removal reason cannot be changed or removed unless the outcome returns to medical referral.',
      }
    }
  } else if (prev?.outcome !== 'medicalReferral' && next.referralRemovedReason != null) {
    return {
      kind: 'rejected',
      status: 400,
      code: 'INVALID_SECTION_PAYLOAD',
      message:
        'A referral removal reason may only be recorded when removing a saved medical referral.',
    }
  }

  if (next.medicalClearanceReceived && !prev?.medicalClearanceReceived) {
    const forbidden = checkClearanceActorPermission(input.actor, input.clearancePolicyMode)
    if (forbidden != null) return forbidden

    const intakeClearedPrior =
      input.otherSectionsRaw?.intakeReview != null &&
      extractIntakeReviewStatus(input.otherSectionsRaw.intakeReview).referralHoldCleared === true
    if (!intakeClearedPrior) {
      const priorHoldSlug = await input.getActivePriorHoldVisitSlug()
      if (priorHoldSlug != null) {
        return {
          kind: 'ok',
          referralTransition: 'cleared_prior_hold',
          clearedPriorHoldVisitSlug: priorHoldSlug,
        }
      }
    }
  }

  return { kind: 'ok' }
}
