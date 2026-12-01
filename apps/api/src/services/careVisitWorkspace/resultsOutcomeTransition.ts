import { resultsOutcomeSectionSchema, type ResultsOutcomeSection } from '@quiver/types'

export type CareWorkspaceReferralTransition =
  | 'removed_entered_in_error'
  | 'cleared_medical_clearance'
  | 'cleared_prior_hold'

export type ResultsOutcomeTransitionCode =
  | 'REFERRAL_REMOVAL_REASON_REQUIRED'
  | 'REFERRAL_ERROR_CORRECTION_LOCKED'
  | 'INVALID_SECTION_PAYLOAD'

export type ResultsOutcomeTransitionDecision =
  | {
      kind: 'ok'
      referralTransition?: CareWorkspaceReferralTransition
      clearedPriorHoldVisitSlug?: string
    }
  | {
      kind: 'rejected'
      code: ResultsOutcomeTransitionCode
      message: string
    }

export interface ResultsOutcomeTransitionInput {
  previousRaw: unknown | null
  nextPayload: unknown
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
): Promise<ResultsOutcomeTransitionDecision> {
  if (next.referralRemovedReason == null) {
    return {
      kind: 'rejected',
      code: 'REFERRAL_REMOVAL_REASON_REQUIRED',
      message: 'A reason is required when removing a saved medical referral.',
    }
  }
  if (next.referralRemovedReason === 'entered_in_error') {
    if (await input.getHasLaterVisitTakenPlace()) {
      return {
        kind: 'rejected',
        code: 'REFERRAL_ERROR_CORRECTION_LOCKED',
        message:
          'This referral cannot be marked as entered in error because a later visit has already taken place.',
      }
    }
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
): Promise<ResultsOutcomeTransitionDecision> {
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
        code: 'INVALID_SECTION_PAYLOAD',
        message:
          'A recorded referral removal reason cannot be changed or removed unless the outcome returns to medical referral.',
      }
    }
  } else if (prev?.outcome !== 'medicalReferral' && next.referralRemovedReason != null) {
    return {
      kind: 'rejected',
      code: 'INVALID_SECTION_PAYLOAD',
      message:
        'A referral removal reason may only be recorded when removing a saved medical referral.',
    }
  }

  if (next.medicalClearanceReceived && !prev?.medicalClearanceReceived) {
    const priorHoldSlug = await input.getActivePriorHoldVisitSlug()
    if (priorHoldSlug != null) {
      return {
        kind: 'ok',
        referralTransition: 'cleared_prior_hold',
        clearedPriorHoldVisitSlug: priorHoldSlug,
      }
    }
  }

  return { kind: 'ok' }
}
