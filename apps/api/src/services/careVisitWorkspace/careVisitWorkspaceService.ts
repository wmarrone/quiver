import {
  CARE_VISIT_WORKSPACE_PATCH_SCHEMAS,
  CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT,
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
  deriveActivePriorReferralHold,
  deriveWorkspaceStepStatuses,
  intakeReviewStoredSectionSchema,
  railModeForAppointmentTypeKey,
  type CareVisitWorkspacePriorEvaluationContext,
  type CareVisitWorkspaceResponse,
  type CareVisitWorkspaceSectionEnvelope,
  type CareVisitWorkspaceSectionKey,
  type CareVisitWorkspaceSectionSchemaMap,
  type CareVisitWorkspaceStatusExtractorMap,
  type PatchCareVisitWorkspaceResponse,
} from '@quiver/types'
import { collectIntakeReviewActorIds, hydrateIntakeReviewForWire } from './actorDisplayNames'
import type {
  CareVisitWorkspaceRow,
  CareVisitWorkspaceStore,
  PriorEvaluationContextRow,
  UpsertBeforeCommitContext,
} from './careVisitWorkspaceStore'
import {
  resolveWorkspaceCapabilities,
  type CareVisitWorkspaceActor,
  type ReferralClearancePolicyMode,
} from './referralClearancePolicy'
import {
  CARE_VISIT_WORKSPACE_TRANSITION_VALIDATORS,
  type CareWorkspaceTransitionErrorCode,
  type SectionTransitionValidatorMap,
} from './sectionTransitionRegistry'

export type CareVisitWorkspaceWarnFn = (message: string, details: Record<string, unknown>) => void
export type CareVisitWorkspaceInfoFn = (message: string, details: Record<string, unknown>) => void

export interface CareVisitWorkspaceServiceOptions {
  sectionSchemas?: CareVisitWorkspaceSectionSchemaMap
  patchSchemas?: CareVisitWorkspaceSectionSchemaMap
  statusExtractors?: CareVisitWorkspaceStatusExtractorMap
  transitionValidators?: SectionTransitionValidatorMap
  clearancePolicyMode?: ReferralClearancePolicyMode
  warn?: CareVisitWorkspaceWarnFn
  info?: CareVisitWorkspaceInfoFn
  now?: () => Date
}

export type GetWorkspaceOutcome =
  | { kind: 'not_found' }
  | {
      kind: 'ok'
      workspace: CareVisitWorkspaceResponse
      workspaceId: number
      priorEvaluationVisitSlug: string | null
      priorReferralHoldVisitSlug: string | null
    }

export type PatchSectionBadRequestCode =
  | 'UNKNOWN_SECTION'
  | 'SECTION_NOT_SHIPPED'
  | CareWorkspaceTransitionErrorCode

export type PatchSectionOutcome =
  | { kind: 'not_found' }
  | {
      kind: 'bad_request'
      code: PatchSectionBadRequestCode
      message: string
    }
  | {
      kind: 'forbidden'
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
      result: PatchCareVisitWorkspaceResponse
    }

export interface CareVisitWorkspaceService {
  getWorkspace(params: {
    orgId: number
    patientSlug: string
    visitSlug: string
    actor?: CareVisitWorkspaceActor
  }): Promise<GetWorkspaceOutcome>

  patchSection(
    params: {
      orgId: number
      actorUserId: number
      actorRoleKeys?: readonly string[]
      actingAsUserId: number | null
      patientSlug: string
      visitSlug: string
      sectionKey: string
      expectedVersion: number
      payload: unknown
    },
    beforeCommit: (ctx: UpsertBeforeCommitContext) => Promise<void>,
  ): Promise<PatchSectionOutcome>
}

const SECTION_KEY_SET: ReadonlySet<string> = new Set(CARE_VISIT_WORKSPACE_SECTION_KEYS)

function defaultWarn(message: string, details: Record<string, unknown>): void {
  console.warn(message, details)
}

function defaultInfo(message: string, details: Record<string, unknown>): void {
  console.info(message, details)
}

function parseCurrentSections(
  row: CareVisitWorkspaceRow | null,
  sectionSchemas: CareVisitWorkspaceSectionSchemaMap,
  warn: CareVisitWorkspaceWarnFn,
): Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope> {
  const out = {} as Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>
  for (const key of CARE_VISIT_WORKSPACE_SECTION_KEYS) {
    const cell = row?.sections[key]
    if (cell == null || cell.raw == null) {
      out[key] = { data: null, version: cell?.version ?? 0 }
      continue
    }
    const schema = sectionSchemas[key]
    if (schema == null) {
      out[key] = { data: cell.raw, version: cell.version }
      continue
    }
    const parsed = schema.safeParse(cell.raw)
    if (!parsed.success) {
      warn('Care visit workspace section failed schema parse on GET', {
        workspaceSlug: row?.slug ?? null,
        sectionKey: key,
        version: cell.version,
      })
      out[key] = { data: null, version: cell.version, unreadable: true }
      continue
    }
    out[key] = { data: parsed.data, version: cell.version }
  }
  return out
}

function parsePriorEvalField(
  raw: unknown | null,
  visitSlug: string,
  sectionKey: 'resultsOutcome' | 'styleSelection' | 'coveragePresentation',
  sectionSchemas: CareVisitWorkspaceSectionSchemaMap,
  warn: CareVisitWorkspaceWarnFn,
): unknown | null {
  if (raw == null) return null
  const schema = sectionSchemas[sectionKey]
  if (schema == null) return raw
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    warn('Prior evaluation section failed schema parse on GET', {
      visitSlug,
      sectionKey,
    })
    return null
  }
  return parsed.data
}

function parsePriorEvaluationContext(
  row: PriorEvaluationContextRow | null,
  sectionSchemas: CareVisitWorkspaceSectionSchemaMap,
  warn: CareVisitWorkspaceWarnFn,
): CareVisitWorkspacePriorEvaluationContext | null {
  if (row == null) return null
  return {
    visitSlug: row.visitSlug,
    visitDate: row.visitDate,
    resultsOutcome: parsePriorEvalField(
      row.resultsOutcome,
      row.visitSlug,
      'resultsOutcome',
      sectionSchemas,
      warn,
    ),
    styleSelection: parsePriorEvalField(
      row.styleSelection,
      row.visitSlug,
      'styleSelection',
      sectionSchemas,
      warn,
    ),
    coveragePresentation: parsePriorEvalField(
      row.coveragePresentation,
      row.visitSlug,
      'coveragePresentation',
      sectionSchemas,
      warn,
    ),
  }
}

async function hydrateSectionDataForWire(
  sectionKey: CareVisitWorkspaceSectionKey,
  data: unknown,
  store: CareVisitWorkspaceStore,
): Promise<unknown> {
  if (sectionKey !== 'intakeReview' || data == null) return data
  const stored = intakeReviewStoredSectionSchema.safeParse(data)
  if (!stored.success) return data
  const actorIds = collectIntakeReviewActorIds(stored.data)
  const names =
    store.resolveActorDisplayNames != null
      ? await store.resolveActorDisplayNames(actorIds)
      : new Map<number, string>()
  return hydrateIntakeReviewForWire(stored.data, names)
}

/**
 * Single writer and reader for `care_visit_workspace` (QVR-268).
 * Zero Suno/NOAH imports, zero outbound work enqueue.
 */
export function createCareVisitWorkspaceService(
  store: CareVisitWorkspaceStore,
  options: CareVisitWorkspaceServiceOptions = {},
): CareVisitWorkspaceService {
  const sectionSchemas = options.sectionSchemas ?? CARE_VISIT_WORKSPACE_SECTION_SCHEMAS
  const patchSchemas =
    options.patchSchemas ??
    (options.sectionSchemas != null ? options.sectionSchemas : CARE_VISIT_WORKSPACE_PATCH_SCHEMAS)
  const statusExtractors = options.statusExtractors ?? CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS
  const transitionValidators: Partial<
    Record<CareVisitWorkspaceSectionKey, SectionTransitionValidator>
  > =
    options.transitionValidators ??
    (options.sectionSchemas != null
      ? Object.fromEntries(
          Object.entries(CARE_VISIT_WORKSPACE_TRANSITION_VALIDATORS).filter(([key]) => {
            const k = key as CareVisitWorkspaceSectionKey
            return sectionSchemas[k] === CARE_VISIT_WORKSPACE_SECTION_SCHEMAS[k]
          }),
        )
      : CARE_VISIT_WORKSPACE_TRANSITION_VALIDATORS)
  const warn = options.warn ?? defaultWarn
  const info = options.info ?? defaultInfo
  const nowFn = options.now ?? (() => new Date())

  return {
    async getWorkspace({ orgId, patientSlug, visitSlug, actor }): Promise<GetWorkspaceOutcome> {
      const visit = await store.resolveLiveVisit(orgId, patientSlug, visitSlug)
      if (visit == null) return { kind: 'not_found' }

      const row = await store.findWorkspace(orgId, visit.visitId)
      const sections = parseCurrentSections(row, sectionSchemas, warn)
      if (sections.intakeReview.data != null && !sections.intakeReview.unreadable) {
        sections.intakeReview = {
          ...sections.intakeReview,
          data: await hydrateSectionDataForWire('intakeReview', sections.intakeReview.data, store),
        }
      }
      const railMode = railModeForAppointmentTypeKey(visit.appointmentTypeKey)

      const priorEvalRow =
        visit.appointmentTypeKey === 'other'
          ? null
          : await store.findPriorEvaluationContext(
              orgId,
              visit.patientId,
              visit.visitId,
              visit.visitAnchorAt,
            )
      const priorEvaluationContext = parsePriorEvaluationContext(priorEvalRow, sectionSchemas, warn)

      const priorHoldPage = await store.listPriorReferralHoldCandidates(
        orgId,
        visit.patientId,
        visit.visitId,
        visit.visitAnchorAt,
      )
      const priorHoldWalk = deriveActivePriorReferralHold(
        priorHoldPage.candidates,
        sectionSchemas,
        statusExtractors,
        (evt) => {
          warn('Skipped unparseable prior-visit section during referral-hold walk', {
            visitSlug: evt.visitSlug,
            sectionKey: evt.sectionKey,
            skippedCount: evt.skippedCount,
          })
        },
        { truncated: priorHoldPage.truncated },
      )
      if (priorHoldWalk.reachedWalkLimit) {
        warn('Prior-visit referral-hold walk reached candidate limit without resolution', {
          visitSlug: visit.visitSlug,
          limit: CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT,
        })
      }

      const hasLaterVisitTakenPlace =
        store.hasLaterVisitTakenPlace != null
          ? await store.hasLaterVisitTakenPlace(orgId, visit, nowFn())
          : undefined

      const stepStatuses = deriveWorkspaceStepStatuses(sections, statusExtractors)
      const capabilities =
        actor != null ? resolveWorkspaceCapabilities(actor, options.clearancePolicyMode) : undefined
      const workspace: CareVisitWorkspaceResponse = {
        workspaceSlug: row?.slug ?? null,
        patientSlug,
        visitSlug: visit.visitSlug,
        visitDate: visit.visitDate,
        appointmentTypeKey: visit.appointmentTypeKey,
        appointmentTypeName: visit.appointmentTypeName,
        railMode,
        sections,
        stepStatuses,
        priorEvaluationContext,
        activePriorReferralHold: priorHoldWalk.activePriorReferralHold,
        priorReferralHoldUnknown: priorHoldWalk.priorReferralHoldUnknown,
        ...(hasLaterVisitTakenPlace !== undefined ? { hasLaterVisitTakenPlace } : {}),
        ...(capabilities !== undefined ? { capabilities } : {}),
      }

      return {
        kind: 'ok',
        workspace,
        workspaceId: row?.id ?? 0,
        priorEvaluationVisitSlug: priorEvaluationContext?.visitSlug ?? null,
        priorReferralHoldVisitSlug: priorHoldWalk.activePriorReferralHold?.visitSlug ?? null,
      }
    },

    async patchSection(params, beforeCommit): Promise<PatchSectionOutcome> {
      if (!SECTION_KEY_SET.has(params.sectionKey)) {
        return {
          kind: 'bad_request',
          code: 'UNKNOWN_SECTION',
          message: 'Unknown workspace section key',
        }
      }
      const sectionKey = params.sectionKey as CareVisitWorkspaceSectionKey
      const schema = patchSchemas[sectionKey]
      if (schema == null) {
        return {
          kind: 'bad_request',
          code: 'SECTION_NOT_SHIPPED',
          message: `Workspace section "${sectionKey}" is not yet enabled for writes`,
        }
      }
      const parsed = schema.safeParse(params.payload)
      if (!parsed.success) {
        return {
          kind: 'bad_request',
          code: 'INVALID_SECTION_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid section payload',
        }
      }

      const now = nowFn()
      const validator = transitionValidators[sectionKey]
      const actor: CareVisitWorkspaceActor = {
        homeUserId: params.actorUserId,
        homeRoleKeys: params.actorRoleKeys ?? [],
        actingAsUserId: params.actingAsUserId,
      }

      const upserted = await store.upsertSectionAtomic(
        {
          orgId: params.orgId,
          patientSlug: params.patientSlug,
          visitSlug: params.visitSlug,
          sectionKey,
          expectedVersion: params.expectedVersion,
          payload: parsed.data,
          actorUserId: params.actorUserId,
          actingAsUserId: params.actingAsUserId,
          now,
          ...(validator != null
            ? {
                validateTransition: (ctx) =>
                  validator({
                    ...ctx,
                    nextPayload: parsed.data,
                    actor,
                    nowIso: now.toISOString(),
                    ...(options.clearancePolicyMode != null
                      ? { clearancePolicyMode: options.clearancePolicyMode }
                      : {}),
                  }),
              }
            : {}),
        },
        beforeCommit,
      )

      if (upserted.kind === 'not_found') return { kind: 'not_found' }
      if (upserted.kind === 'version_conflict') return upserted
      if (upserted.kind === 'transition_rejected') {
        warn('Care visit workspace referral transition rejected', {
          event: 'care_workspace.referral_transition_rejected',
          code: upserted.code,
          orgId: params.orgId,
          patientSlug: params.patientSlug,
          visitSlug: params.visitSlug,
        })
        if (upserted.status === 403) {
          return {
            kind: 'forbidden',
            code: upserted.code,
            message: upserted.message,
          }
        }
        return {
          kind: 'bad_request',
          code: upserted.code,
          message: upserted.message,
        }
      }
      if (upserted.referralTransition != null) {
        info('Care visit workspace referral transition recorded', {
          event: 'care_workspace.referral_transition',
          orgId: params.orgId,
          patientSlug: params.patientSlug,
          visitSlug: params.visitSlug,
          workspaceSlug: upserted.workspaceSlug,
          version: upserted.version,
          referralTransition: upserted.referralTransition,
        })
      }
      const responseData = await hydrateSectionDataForWire(
        sectionKey,
        upserted.storedPayload ?? parsed.data,
        store,
      )
      return {
        kind: 'ok',
        result: {
          workspaceSlug: upserted.workspaceSlug,
          sectionKey,
          data: responseData,
          version: upserted.version,
        },
      }
    },
  }
}
