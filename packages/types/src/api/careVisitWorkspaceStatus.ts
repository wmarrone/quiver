import { extractIntakeReviewStatus } from './careIntakeReview.js'
import { extractResultsOutcomeStatus } from './careResultsOutcome.js'
import {
  CARE_VISIT_STEP_TO_SECTION,
  CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  CARE_VISIT_WORKSPACE_STEP_KEYS,
  type CareVisitWorkspaceActivePriorReferralHold,
  type CareVisitWorkspaceRailMode,
  type CareVisitWorkspaceSectionEnvelope,
  type CareVisitWorkspaceSectionKey,
  type CareVisitWorkspaceSectionSchemaMap,
  type CareVisitWorkspaceStepKey,
  type CareVisitWorkspaceStepStatus,
  type CareWorkspaceNotNeededReason,
} from './careVisitWorkspace.js'

/** Result returned by a downstream card's pure section status extractor. */
export interface SectionStatusExtractorResult {
  complete: boolean
  /** True when this section establishes an active medical-referral hold (header badge + FLO268P-2). */
  referralHoldActive?: boolean
  /** True when this section documents medical clearance of a prior hold (FLO268P-2). */
  referralHoldCleared?: boolean
  /** Owning card decides which later steps become `'not_needed'` and with which fixed reason. */
  notNeededDownstream?: {
    steps: readonly CareVisitWorkspaceStepKey[]
    reason: CareWorkspaceNotNeededReason
  } | null
}

export type SectionStatusExtractor = (payload: unknown) => SectionStatusExtractorResult

export type CareVisitWorkspaceStatusExtractorMap = Partial<
  Record<CareVisitWorkspaceSectionKey, SectionStatusExtractor | null>
>

/**
 * Static status extractor registry (all `null` in QVR-268).
 * Downstream Wave 1 cards register their own pure extractors here.
 */
export const CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS = {
  intakeReview: extractIntakeReviewStatus,
  earCheck: null,
  resultsOutcome: extractResultsOutcomeStatus,
  styleSelection: null,
  coveragePresentation: null,
  baselineGoals: null,
  fitVerification: null,
  firstListen: null,
} as const satisfies Record<CareVisitWorkspaceSectionKey, SectionStatusExtractor | null>

export interface PriorReferralHoldCandidate {
  visitSlug: string
  visitDate: string | null
  intakeReview: unknown | null
  resultsOutcome: unknown | null
}

export type PriorReferralHoldSectionKey = 'intakeReview' | 'resultsOutcome'

export interface PriorReferralHoldUnparseableEvent {
  visitSlug: string
  sectionKey: PriorReferralHoldSectionKey
  /** 1-based running count of unparseable prior sections skipped so far in this walk (BH268P-5). */
  skippedCount: number
}

export const CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT = 25

export interface PriorReferralHoldWalkOptions {
  /** True when the store has strictly older candidate visits past `CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT`. */
  truncated?: boolean
}

export interface PriorReferralHoldWalkResult {
  activePriorReferralHold: CareVisitWorkspaceActivePriorReferralHold | null
  /**
   * True when the walk skipped at least one unparseable prior section (BH268P-5)
   * or hit the candidate walk limit without resolving a hold or clearance (FLO268C-2).
   */
  priorReferralHoldUnknown: boolean
  skippedSectionCount: number
  /** True when the walk exhausted all inspected candidates without resolving and older candidates were truncated (FLO268C-2). */
  reachedWalkLimit: boolean
}

export type ActiveReferralHoldState =
  | { active: false }
  | {
      active: true
      origin: 'current_visit' | 'prior_visit'
      visitSlug: string | null
      visitDate: string | null
      source: 'intake_hold' | 'results_referral'
    }

const FITTING_PRIOR_EVAL_STEPS: readonly CareVisitWorkspaceStepKey[] = [
  'intake',
  'ear-check',
  'goals',
  'fit-rem',
]

function evaluateEnvelope(
  envelope: CareVisitWorkspaceSectionEnvelope | undefined,
  extractor: SectionStatusExtractor | null | undefined,
): SectionStatusExtractorResult | null {
  if (envelope == null || envelope.data == null || envelope.unreadable === true) {
    return null
  }
  if (extractor == null) {
    return { complete: true, notNeededDownstream: null }
  }
  return extractor(envelope.data)
}

/**
 * Pure single-source-of-truth step-status derivation (Bob R1 #1, Flo Q3(a)-(b)).
 *
 * - Hardcodes zero clinical step rules: only an owning card's registered extractor emits cascades.
 * - Cascades apply strictly forward (`indexOf(target) > indexOf(source)`).
 * - Earlier upstream cascades win deterministically over later ones targeting the same step.
 * - Reversal is lossless: downstream JSON is untouched so clearing a hold/outcome recomputes
 *   populated steps back to `'done'` and empty steps back to `'not_started'`.
 */
export function deriveWorkspaceStepStatuses(
  sections: Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>,
  extractors: CareVisitWorkspaceStatusExtractorMap = CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
): Record<CareVisitWorkspaceStepKey, CareVisitWorkspaceStepStatus> {
  const resultsByStep = new Map<CareVisitWorkspaceStepKey, SectionStatusExtractorResult | null>()
  const statuses = {} as Record<CareVisitWorkspaceStepKey, CareVisitWorkspaceStepStatus>

  for (const stepKey of CARE_VISIT_WORKSPACE_STEP_KEYS) {
    const sectionKey = CARE_VISIT_STEP_TO_SECTION[stepKey]
    const extracted = evaluateEnvelope(sections[sectionKey], extractors[sectionKey])
    resultsByStep.set(stepKey, extracted)
    statuses[stepKey] = {
      status: extracted?.complete === true ? 'done' : 'not_started',
    }
  }

  const stepIndex = new Map<CareVisitWorkspaceStepKey, number>(
    CARE_VISIT_WORKSPACE_STEP_KEYS.map((key, idx) => [key, idx]),
  )
  const cascaded = new Set<CareVisitWorkspaceStepKey>()

  for (let sourceIdx = 0; sourceIdx < CARE_VISIT_WORKSPACE_STEP_KEYS.length; sourceIdx += 1) {
    const sourceStep = CARE_VISIT_WORKSPACE_STEP_KEYS[sourceIdx]!
    const cascade = resultsByStep.get(sourceStep)?.notNeededDownstream
    if (cascade == null) continue
    for (const targetStep of cascade.steps) {
      const targetIdx = stepIndex.get(targetStep)
      if (targetIdx == null || targetIdx <= sourceIdx) continue
      if (cascaded.has(targetStep)) continue
      cascaded.add(targetStep)
      statuses[targetStep] = { status: 'not_needed', reason: cascade.reason }
    }
  }

  return statuses
}

function parseCandidateSection(
  raw: unknown | null,
  visitSlug: string,
  sectionKey: PriorReferralHoldSectionKey,
  sectionSchemas: CareVisitWorkspaceSectionSchemaMap,
  extractors: CareVisitWorkspaceStatusExtractorMap,
  state: { skippedCount: number },
  onUnparseable?: (event: PriorReferralHoldUnparseableEvent) => void,
): SectionStatusExtractorResult | null {
  if (raw == null) return null
  const schema = sectionSchemas[sectionKey]
  const extractor = extractors[sectionKey]
  if (schema != null) {
    const parsed = schema.safeParse(raw)
    if (!parsed.success) {
      state.skippedCount += 1
      onUnparseable?.({ visitSlug, sectionKey, skippedCount: state.skippedCount })
      return null
    }
    return extractor != null ? extractor(parsed.data) : null
  }
  return extractor != null ? extractor(raw) : null
}

/**
 * Pure newest-to-oldest prior-visit walk for carried-forward medical referral holds
 * (FLO268P-2, Bob R2 #2, Flo R2 P-7, BH268P-5, FLO268C-2).
 *
 * - Never throws on unparseable stored rows: skips them, increments `skippedCount`, invokes
 *   `onUnparseable`, and sets `priorReferralHoldUnknown: true` whenever any section was skipped.
 * - If the walk hits its candidate limit without finding a hold or clearance (`options.truncated`),
 *   sets `priorReferralHoldUnknown: true` and `reachedWalkLimit: true`.
 * - Within a single prior visit, an active hold (`intakeReview` then `resultsOutcome`) beats
 *   clearance (`referralHoldCleared`), matching `resolveActiveReferralHoldState`.
 */
export function deriveActivePriorReferralHold(
  candidatesNewestFirst: readonly PriorReferralHoldCandidate[],
  sectionSchemas: CareVisitWorkspaceSectionSchemaMap = CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  extractors: CareVisitWorkspaceStatusExtractorMap = CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
  onUnparseable?: (event: PriorReferralHoldUnparseableEvent) => void,
  options?: PriorReferralHoldWalkOptions,
): PriorReferralHoldWalkResult {
  const state = { skippedCount: 0 }

  for (const candidate of candidatesNewestFirst) {
    const intakeResult = parseCandidateSection(
      candidate.intakeReview,
      candidate.visitSlug,
      'intakeReview',
      sectionSchemas,
      extractors,
      state,
      onUnparseable,
    )
    const resultsResult = parseCandidateSection(
      candidate.resultsOutcome,
      candidate.visitSlug,
      'resultsOutcome',
      sectionSchemas,
      extractors,
      state,
      onUnparseable,
    )

    if (intakeResult?.referralHoldActive === true) {
      return {
        activePriorReferralHold: {
          visitSlug: candidate.visitSlug,
          visitDate: candidate.visitDate,
          source: 'intake_hold',
        },
        priorReferralHoldUnknown: state.skippedCount > 0,
        skippedSectionCount: state.skippedCount,
        reachedWalkLimit: false,
      }
    }
    if (resultsResult?.referralHoldActive === true) {
      return {
        activePriorReferralHold: {
          visitSlug: candidate.visitSlug,
          visitDate: candidate.visitDate,
          source: 'results_referral',
        },
        priorReferralHoldUnknown: state.skippedCount > 0,
        skippedSectionCount: state.skippedCount,
        reachedWalkLimit: false,
      }
    }
    if (intakeResult?.referralHoldCleared === true || resultsResult?.referralHoldCleared === true) {
      return {
        activePriorReferralHold: null,
        priorReferralHoldUnknown: state.skippedCount > 0,
        skippedSectionCount: state.skippedCount,
        reachedWalkLimit: false,
      }
    }
  }

  const reachedWalkLimit = options?.truncated === true
  return {
    activePriorReferralHold: null,
    priorReferralHoldUnknown: state.skippedCount > 0 || reachedWalkLimit,
    skippedSectionCount: state.skippedCount,
    reachedWalkLimit,
  }
}

/**
 * Sole owner that combines current-visit hold/clearance with carried-forward `activePriorReferralHold`
 * (Bob R2 #2, Flo R2 P-7). Neither the server nor the client cache mutates `activePriorReferralHold`
 * when this visit records clearance; only this pure helper resolves the displayed badge state.
 */
export function resolveActiveReferralHoldState(
  sections: Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>,
  currentVisitDate: string | null,
  activePriorReferralHold: CareVisitWorkspaceActivePriorReferralHold | null,
  extractors: CareVisitWorkspaceStatusExtractorMap = CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
): ActiveReferralHoldState {
  const intakeResult =
    extractors.intakeReview != null
      ? evaluateEnvelope(sections.intakeReview, extractors.intakeReview)
      : null
  const resultsResult =
    extractors.resultsOutcome != null
      ? evaluateEnvelope(sections.resultsOutcome, extractors.resultsOutcome)
      : null

  if (intakeResult?.referralHoldActive === true) {
    return {
      active: true,
      origin: 'current_visit',
      visitSlug: null,
      visitDate: currentVisitDate,
      source: 'intake_hold',
    }
  }
  if (resultsResult?.referralHoldActive === true) {
    return {
      active: true,
      origin: 'current_visit',
      visitSlug: null,
      visitDate: currentVisitDate,
      source: 'results_referral',
    }
  }
  if (intakeResult?.referralHoldCleared === true || resultsResult?.referralHoldCleared === true) {
    return { active: false }
  }
  if (activePriorReferralHold != null) {
    return {
      active: true,
      origin: 'prior_visit',
      visitSlug: activePriorReferralHold.visitSlug,
      visitDate: activePriorReferralHold.visitDate,
      source: activePriorReferralHold.source,
    }
  }
  return { active: false }
}

/**
 * True when either current-visit referral-hold section (`intakeReview` or `resultsOutcome`)
 * failed schema parse on GET, so the header must show a hold-unknown notice instead of "no hold"
 * (QVR-222 BH222S-6, AC 23).
 */
export function hasUnreadableReferralHoldSection(
  sections: Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>,
): boolean {
  return sections.intakeReview.unreadable === true || sections.resultsOutcome.unreadable === true
}

/** Visible rail steps for a visit's rail mode and prior-evaluation availability (Flo Q2(a)). */
export function visibleStepKeysForWorkspace(
  railMode: CareVisitWorkspaceRailMode,
  hasPriorEvaluation: boolean,
): readonly CareVisitWorkspaceStepKey[] {
  if (railMode === 'unsupported') return []
  if (railMode === 'fitting' && hasPriorEvaluation) return FITTING_PRIOR_EVAL_STEPS
  return CARE_VISIT_WORKSPACE_STEP_KEYS
}
