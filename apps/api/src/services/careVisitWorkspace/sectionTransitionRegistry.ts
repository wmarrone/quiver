import type { CareVisitWorkspaceSectionKey, ReferralTransitionAuditValue } from '@quiver/types'
import { validateIntakeReviewTransition } from './intakeReviewTransition'
import type {
  CareVisitWorkspaceActor,
  ReferralClearancePolicyMode,
} from './referralClearancePolicy'
import { validateResultsOutcomeTransition } from './resultsOutcomeTransition'

export type CareWorkspaceReferralTransitionAudit =
  | ReferralTransitionAuditValue
  | readonly ReferralTransitionAuditValue[]

export type CareWorkspaceTransitionErrorCode =
  | 'REFERRAL_REMOVAL_REASON_REQUIRED'
  | 'REFERRAL_ERROR_CORRECTION_LOCKED'
  | 'REFERRAL_CLEARANCE_FORBIDDEN'
  | 'NO_ACTIVE_HOLD_TO_CLEAR'
  | 'INVALID_HOLD_TRANSITION'
  | 'HISTORY_APPEND_ONLY_VIOLATION'
  | 'INVALID_INTAKE_SNAPSHOT'
  | 'SECTION_UNREADABLE'
  | 'INVALID_SECTION_PAYLOAD'

export interface SectionTransitionContext {
  readonly previousRaw: unknown | null
  readonly otherSectionsRaw?: Partial<Record<CareVisitWorkspaceSectionKey, unknown | null>>
  readonly nextPayload: unknown
  readonly actor: CareVisitWorkspaceActor
  readonly nowIso: string
  readonly clearancePolicyMode?: ReferralClearancePolicyMode
  readonly getHasLaterVisitTakenPlace: () => Promise<boolean>
  readonly getActivePriorHoldVisitSlug: () => Promise<string | null>
  readonly verifyPatientIntakeSnapshot?: (slug: string, version: number) => Promise<boolean>
  readonly resolveActorDisplayNames?: (userIds: readonly number[]) => Promise<Map<number, string>>
}

export type SectionTransitionDecision =
  | {
      readonly kind: 'ok'
      readonly payloadToStore?: unknown
      readonly referralTransition?: CareWorkspaceReferralTransitionAudit
      readonly clearedPriorHoldVisitSlug?: string
    }
  | {
      readonly kind: 'rejected'
      readonly status: 400 | 403
      readonly code: CareWorkspaceTransitionErrorCode
      readonly message: string
    }

export type SectionTransitionValidator = (
  ctx: SectionTransitionContext,
) => Promise<SectionTransitionDecision>

export type SectionTransitionValidatorMap = Partial<
  Record<CareVisitWorkspaceSectionKey, SectionTransitionValidator | null>
>

/**
 * Formats 0, 1, or N audit transition tokens into the single canonical audit field value:
 * - 0 -> `undefined`
 * - 1 -> single string (preserves all existing QVR-224 audit assertions)
 * - >= 2 -> closed array of `ReferralTransitionAuditValue`
 */
export function formatReferralTransitionAudit(
  transitions: readonly ReferralTransitionAuditValue[],
): CareWorkspaceReferralTransitionAudit | undefined {
  if (transitions.length === 0) return undefined
  if (transitions.length === 1) return transitions[0]
  return [...transitions]
}

/**
 * Static per-section in-transaction transition validator registry (QVR-222 Bob 1, BH222S-2).
 * Mirrors `CARE_VISIT_WORKSPACE_SECTION_SCHEMAS` and `CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS`.
 */
export const CARE_VISIT_WORKSPACE_TRANSITION_VALIDATORS = {
  intakeReview: validateIntakeReviewTransition,
  earCheck: null,
  resultsOutcome: validateResultsOutcomeTransition,
  styleSelection: null,
  coveragePresentation: null,
  baselineGoals: null,
  fitVerification: null,
  firstListen: null,
} as const satisfies Record<CareVisitWorkspaceSectionKey, SectionTransitionValidator | null>
