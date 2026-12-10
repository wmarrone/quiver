import type {
  CareVisitWorkspaceSectionKey,
  PriorReferralHoldCandidate,
  QuiverAppointmentTypeKey,
} from '@quiver/types'
import type {
  CareWorkspaceReferralTransitionAudit,
  CareWorkspaceTransitionErrorCode,
  SectionTransitionContext,
  SectionTransitionDecision,
} from './sectionTransitionRegistry'

export interface WorkspaceLiveVisitRow {
  patientId: number
  visitId: string
  visitSlug: string
  visitAnchorAt: Date | null
  visitDate: string | null
  timeZone?: string
  appointmentTypeKey: QuiverAppointmentTypeKey | null
  appointmentTypeName: string | null
}

export interface WorkspaceSectionCell {
  raw: unknown | null
  version: number
}

export interface CareVisitWorkspaceRow {
  id: number
  slug: string
  orgId: number
  cdrVisitId: string
  sections: Record<CareVisitWorkspaceSectionKey, WorkspaceSectionCell>
}

export interface PriorEvaluationContextRow {
  visitSlug: string
  visitDate: string | null
  resultsOutcome: unknown | null
  styleSelection: unknown | null
  coveragePresentation: unknown | null
}

export type UpsertTransitionContext = Omit<
  SectionTransitionContext,
  'nextPayload' | 'actor' | 'nowIso' | 'clearancePolicyMode'
>

export interface UpsertSectionAtomicParams {
  orgId: number
  patientSlug: string
  visitSlug: string
  sectionKey: CareVisitWorkspaceSectionKey
  expectedVersion: number
  payload: unknown
  actorUserId: number
  actingAsUserId: number | null
  now?: Date
  validateTransition?: (ctx: UpsertTransitionContext) => Promise<SectionTransitionDecision>
}

export interface UpsertBeforeCommitContext {
  workspaceId: number
  workspaceSlug: string
  version: number
  referralTransition?: CareWorkspaceReferralTransitionAudit
  clearedPriorHoldVisitSlug?: string
}

export type UpsertSectionAtomicResult =
  | { kind: 'not_found' }
  | {
      kind: 'transition_rejected'
      status?: 400 | 403
      code: CareWorkspaceTransitionErrorCode
      message: string
    }
  | {
      kind: 'version_conflict'
      sectionKey: CareVisitWorkspaceSectionKey
      currentVersion: number
    }
  | {
      kind: 'ok'
      workspaceId: number
      workspaceSlug: string
      version: number
      storedPayload?: unknown
      referralTransition?: CareWorkspaceReferralTransitionAudit
      clearedPriorHoldVisitSlug?: string
    }

export interface PriorReferralHoldCandidatePage {
  candidates: PriorReferralHoldCandidate[]
  truncated: boolean
}

/**
 * Ports-and-store persistence boundary for `care_visit_workspace` (QVR-268).
 * Every lookup is scoped explicitly to `orgId`.
 */
export interface CareVisitWorkspaceStore {
  resolveLiveVisit(
    orgId: number,
    patientSlug: string,
    visitSlug: string,
  ): Promise<WorkspaceLiveVisitRow | null>

  findWorkspace(orgId: number, cdrVisitId: string): Promise<CareVisitWorkspaceRow | null>

  findPriorEvaluationContext(
    orgId: number,
    patientId: number,
    currentVisitId: string,
    currentAnchorAt: Date | null,
  ): Promise<PriorEvaluationContextRow | null>

  listPriorReferralHoldCandidates(
    orgId: number,
    patientId: number,
    currentVisitId: string,
    currentAnchorAt: Date | null,
  ): Promise<PriorReferralHoldCandidatePage>

  hasLaterVisitTakenPlace?(
    orgId: number,
    liveVisit: WorkspaceLiveVisitRow,
    now?: Date,
  ): Promise<boolean>

  resolveActorDisplayNames?(userIds: readonly number[]): Promise<Map<number, string>>

  upsertSectionAtomic(
    params: UpsertSectionAtomicParams,
    beforeCommit: (ctx: UpsertBeforeCommitContext) => Promise<void>,
  ): Promise<UpsertSectionAtomicResult>
}
