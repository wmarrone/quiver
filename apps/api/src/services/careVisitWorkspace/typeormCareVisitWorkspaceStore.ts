import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import {
  CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT,
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
  QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS,
  deriveActivePriorReferralHold,
  generateSlug,
  isQuiverAppointmentTypeKey,
  type CareVisitWorkspaceSectionKey,
  type PriorReferralHoldCandidate,
  type QuiverAppointmentTypeKey,
} from '@quiver/types'
import { CareVisitWorkspace } from '../../entities/CareVisitWorkspace'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrVisit } from '../../entities/CdrVisit'
import { isActivePatient } from '../cdr/activePatient'
import { resolveVisitCalendarDate } from '../cdr/visitAnchorDate'
import { resolveCivilTimeZone } from '../time/civilDate'
import { resolveActorDisplayNames, resolveActorDisplayNamesWithManager } from './actorDisplayNames'
import type {
  CareVisitWorkspaceRow,
  CareVisitWorkspaceStore,
  PriorEvaluationContextRow,
  PriorReferralHoldCandidatePage,
  UpsertBeforeCommitContext,
  UpsertSectionAtomicParams,
  UpsertSectionAtomicResult,
  WorkspaceLiveVisitRow,
  WorkspaceSectionCell,
} from './careVisitWorkspaceStore'
import { verifyPatientIntakeSnapshotWithManager } from './intakeSnapshotOwnership'
import { evaluateLaterVisitTakenPlace, type LaterVisitCandidate } from './laterVisitLock'
import type { CareWorkspaceReferralTransitionAudit } from './sectionTransitionRegistry'

const MYSQL_DUPLICATE_ENTRY = 'ER_DUP_ENTRY'

/** Static allowlisted section-to-column map. No SQL identifier is ever built from request input. */
const SECTION_COLUMN_MAP: Record<
  CareVisitWorkspaceSectionKey,
  { dataCol: string; versionCol: string }
> = {
  intakeReview: { dataCol: 'intake_review', versionCol: 'intake_review_version' },
  earCheck: { dataCol: 'ear_check', versionCol: 'ear_check_version' },
  resultsOutcome: { dataCol: 'results_outcome', versionCol: 'results_outcome_version' },
  styleSelection: { dataCol: 'style_selection', versionCol: 'style_selection_version' },
  coveragePresentation: {
    dataCol: 'coverage_presentation',
    versionCol: 'coverage_presentation_version',
  },
  baselineGoals: { dataCol: 'baseline_goals', versionCol: 'baseline_goals_version' },
  fitVerification: { dataCol: 'fit_verification', versionCol: 'fit_verification_version' },
  firstListen: { dataCol: 'first_listen', versionCol: 'first_listen_version' },
}

export interface CareVisitWorkspaceStoreTestHooks {
  /** Test-only barrier awaited after an empty workspace lookup and before INSERT (Bob R1 #5). */
  onAfterEmptyLookup?: () => Promise<void>
}

class ConflictRollbackSentinel extends Error {
  constructor(readonly reason: 'first_write_race' | 'version_mismatch') {
    super(reason)
  }
}

function isDuplicateEntry(err: unknown): boolean {
  if (typeof err !== 'object' || err == null) return false
  const e = err as {
    code?: unknown
    errno?: unknown
    driverError?: { code?: unknown; errno?: unknown }
  }
  return (
    e.code === MYSQL_DUPLICATE_ENTRY ||
    e.errno === 1062 ||
    e.driverError?.code === MYSQL_DUPLICATE_ENTRY ||
    e.driverError?.errno === 1062
  )
}

function parseJsonCell(value: unknown): unknown | null {
  if (value == null) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return value
    }
  }
  return value
}

function toDateCell(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return null
}

function toWorkspaceRow(e: CareVisitWorkspace): CareVisitWorkspaceRow {
  const sections: Record<CareVisitWorkspaceSectionKey, WorkspaceSectionCell> = {
    intakeReview: { raw: parseJsonCell(e.intakeReview), version: e.intakeReviewVersion },
    earCheck: { raw: parseJsonCell(e.earCheck), version: e.earCheckVersion },
    resultsOutcome: { raw: parseJsonCell(e.resultsOutcome), version: e.resultsOutcomeVersion },
    styleSelection: { raw: parseJsonCell(e.styleSelection), version: e.styleSelectionVersion },
    coveragePresentation: {
      raw: parseJsonCell(e.coveragePresentation),
      version: e.coveragePresentationVersion,
    },
    baselineGoals: { raw: parseJsonCell(e.baselineGoals), version: e.baselineGoalsVersion },
    fitVerification: { raw: parseJsonCell(e.fitVerification), version: e.fitVerificationVersion },
    firstListen: { raw: parseJsonCell(e.firstListen), version: e.firstListenVersion },
  }
  return {
    id: e.id,
    slug: e.slug,
    orgId: e.orgId,
    cdrVisitId: String(e.cdrVisitId),
    sections,
  }
}

async function resolveLiveVisitWithManager(
  em: EntityManager,
  orgId: number,
  patientSlug: string,
  visitSlug: string,
): Promise<WorkspaceLiveVisitRow | null> {
  const patient = await em.getRepository(CdrPatient).findOne({
    where: { orgId, slug: patientSlug },
  })
  if (patient == null || !isActivePatient(patient)) return null

  const visit = await em.getRepository(CdrVisit).findOne({
    where: { orgId, slug: visitSlug, patientId: patient.id, deactivatedAt: IsNull() },
    relations: { appointmentType: true, location: true },
  })
  if (visit == null) return null

  const liveType =
    visit.appointmentType != null && visit.appointmentType.deactivatedAt == null
      ? visit.appointmentType
      : null
  const rawKey = liveType?.quiverAppointmentTypeKey ?? null
  const appointmentTypeKey: QuiverAppointmentTypeKey | null =
    rawKey != null && isQuiverAppointmentTypeKey(rawKey) ? rawKey : null
  const timeZone = resolveCivilTimeZone(visit.location?.timeZone)
  const anchorAt = visit.visitAnchorAt ?? visit.scheduledAt ?? visit.startedAt ?? null

  return {
    patientId: patient.id,
    visitId: String(visit.id),
    visitSlug: visit.slug,
    visitAnchorAt: anchorAt,
    visitDate: resolveVisitCalendarDate(visit.visitAnchorDate, anchorAt, timeZone),
    timeZone,
    appointmentTypeKey,
    appointmentTypeName: liveType?.name ?? null,
  }
}

async function listPriorReferralHoldCandidatesWithManager(
  em: EntityManager,
  orgId: number,
  patientId: number,
  currentVisitId: string,
  currentAnchorAt: Date | null,
): Promise<PriorReferralHoldCandidatePage> {
  if (currentAnchorAt == null) return { candidates: [], truncated: false }
  const rows = (await em.query(
    `SELECT
       v.slug AS visitSlug,
       v.visit_anchor_date AS visitAnchorDate,
       v.visit_anchor_at AS visitAnchorAt,
       l.time_zone AS locationTimeZone,
       w.intake_review AS intakeReview,
       w.results_outcome AS resultsOutcome
     FROM care_visit_workspace w
     INNER JOIN cdr_visit v ON v.id = w.cdr_visit_id
     LEFT JOIN location l ON l.id = v.location_id
     WHERE w.org_id = ?
       AND w.deactivated_at IS NULL
       AND v.org_id = ?
       AND v.patient_id = ?
       AND v.deactivated_at IS NULL
       AND v.id <> ?
       AND v.visit_anchor_at IS NOT NULL
       AND v.visit_anchor_at < ?
       AND (w.intake_review IS NOT NULL OR w.results_outcome IS NOT NULL)
     ORDER BY v.visit_anchor_at DESC, v.id DESC
     LIMIT ?`,
    [
      orgId,
      orgId,
      patientId,
      currentVisitId,
      currentAnchorAt,
      CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT + 1,
    ],
  )) as Array<Record<string, unknown>>

  const truncated = rows.length > CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT
  const pageRows = truncated ? rows.slice(0, CARE_VISIT_WORKSPACE_PRIOR_HOLD_WALK_LIMIT) : rows
  const candidates: PriorReferralHoldCandidate[] = pageRows.map((r) => ({
    visitSlug: String(r.visitSlug),
    visitDate: resolveVisitCalendarDate(
      r.visitAnchorDate,
      r.visitAnchorAt,
      typeof r.locationTimeZone === 'string' ? r.locationTimeZone : null,
    ),
    intakeReview: parseJsonCell(r.intakeReview),
    resultsOutcome: parseJsonCell(r.resultsOutcome),
  }))
  return { candidates, truncated }
}

async function hasLaterVisitTakenPlaceWithManager(
  em: EntityManager,
  orgId: number,
  liveVisit: WorkspaceLiveVisitRow,
  now: Date,
): Promise<boolean> {
  const timeZone = resolveCivilTimeZone(liveVisit.timeZone)
  if (liveVisit.visitDate == null || liveVisit.visitAnchorAt == null) return true
  const rows = (await em.query(
    `SELECT v.id AS visitId, v.visit_anchor_date AS visitAnchorDate,
            COALESCE(v.visit_anchor_at, v.scheduled_at, v.started_at) AS visitAnchorAt,
            l.time_zone AS locationTimeZone,
            v.status AS status
     FROM cdr_visit v
     LEFT JOIN location l ON l.id = v.location_id
     WHERE v.org_id = ? AND v.patient_id = ? AND v.deactivated_at IS NULL AND v.id <> ?`,
    [orgId, liveVisit.patientId, liveVisit.visitId],
  )) as Array<Record<string, unknown>>
  const candidates: LaterVisitCandidate[] = rows.map((r) => {
    const anchorAt = toDateCell(r.visitAnchorAt)
    return {
      visitId: String(r.visitId),
      visitAnchorAt: anchorAt,
      visitDate: resolveVisitCalendarDate(
        r.visitAnchorDate,
        anchorAt,
        typeof r.locationTimeZone === 'string' ? r.locationTimeZone : null,
      ),
      status: typeof r.status === 'string' ? r.status : null,
    }
  })
  return evaluateLaterVisitTakenPlace(
    {
      visitId: liveVisit.visitId,
      visitAnchorAt: liveVisit.visitAnchorAt,
      visitDate: liveVisit.visitDate,
      timeZone,
    },
    candidates,
    now,
  )
}

function readAffectedRows(raw: unknown): number {
  if (raw == null || typeof raw !== 'object') return 0
  if (
    'affectedRows' in raw &&
    typeof (raw as { affectedRows: unknown }).affectedRows === 'number'
  ) {
    return (raw as { affectedRows: number }).affectedRows
  }
  if ('affected' in raw && typeof (raw as { affected: unknown }).affected === 'number') {
    return (raw as { affected: number }).affected
  }
  return 0
}

function readInsertId(raw: unknown): number {
  if (raw != null && typeof raw === 'object' && 'insertId' in raw) {
    const id = Number((raw as { insertId: unknown }).insertId)
    if (Number.isFinite(id) && id > 0) return id
  }
  return 0
}

interface TransitionMeta {
  storedPayload?: unknown
  referralTransition?: CareWorkspaceReferralTransitionAudit
  clearedPriorHoldVisitSlug?: string
}

async function insertFirstSection(
  em: EntityManager,
  cols: { dataCol: string; versionCol: string },
  params: UpsertSectionAtomicParams,
  visitId: string,
  jsonPayload: string,
  meta: TransitionMeta,
  testHooks: CareVisitWorkspaceStoreTestHooks | undefined,
  beforeCommit: (ctx: UpsertBeforeCommitContext) => Promise<void>,
): Promise<UpsertSectionAtomicResult> {
  if (params.expectedVersion !== 0) {
    return {
      kind: 'version_conflict',
      sectionKey: params.sectionKey,
      currentVersion: 0,
    }
  }
  await testHooks?.onAfterEmptyLookup?.()
  const newSlug = generateSlug()
  let insertRes: unknown
  try {
    insertRes = await em.query(
      `INSERT INTO \`care_visit_workspace\`
         (\`slug\`, \`org_id\`, \`cdr_visit_id\`, \`${cols.dataCol}\`, \`${cols.versionCol}\`, \`updated_by_user_id\`, \`acting_as_user_id\`)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [newSlug, params.orgId, visitId, jsonPayload, params.actorUserId, params.actingAsUserId],
    )
  } catch (err) {
    if (isDuplicateEntry(err)) {
      throw new ConflictRollbackSentinel('first_write_race')
    }
    throw err
  }
  const workspaceId = readInsertId(insertRes)
  const { storedPayload: _stored, ...auditMeta } = meta
  await beforeCommit({ workspaceId, workspaceSlug: newSlug, version: 1, ...auditMeta })
  return { kind: 'ok', workspaceId, workspaceSlug: newSlug, version: 1, ...meta }
}

async function updateExistingSection(
  em: EntityManager,
  cols: { dataCol: string; versionCol: string },
  existing: CareVisitWorkspace,
  params: UpsertSectionAtomicParams,
  jsonPayload: string,
  meta: TransitionMeta,
  beforeCommit: (ctx: UpsertBeforeCommitContext) => Promise<void>,
): Promise<UpsertSectionAtomicResult> {
  const updateRes: unknown = await em.query(
    `UPDATE \`care_visit_workspace\`
     SET \`${cols.dataCol}\` = ?,
         \`${cols.versionCol}\` = \`${cols.versionCol}\` + 1,
         \`updated_by_user_id\` = ?,
         \`acting_as_user_id\` = ?,
         \`updated_at\` = NOW(3)
     WHERE \`id\` = ?
       AND \`org_id\` = ?
       AND \`deactivated_at\` IS NULL
       AND \`${cols.versionCol}\` = ?`,
    [
      jsonPayload,
      params.actorUserId,
      params.actingAsUserId,
      existing.id,
      params.orgId,
      params.expectedVersion,
    ],
  )
  if (readAffectedRows(updateRes) === 0) {
    throw new ConflictRollbackSentinel('version_mismatch')
  }
  const newVersion = params.expectedVersion + 1
  const { storedPayload: _stored, ...auditMeta } = meta
  await beforeCommit({
    workspaceId: existing.id,
    workspaceSlug: existing.slug,
    version: newVersion,
    ...auditMeta,
  })
  return {
    kind: 'ok',
    workspaceId: existing.id,
    workspaceSlug: existing.slug,
    version: newVersion,
    ...meta,
  }
}

export function createTypeormCareVisitWorkspaceStore(
  dataSource: DataSource,
  testHooks?: CareVisitWorkspaceStoreTestHooks,
): CareVisitWorkspaceStore {
  async function readCommittedSectionVersion(
    orgId: number,
    cdrVisitId: string,
    sectionKey: CareVisitWorkspaceSectionKey,
  ): Promise<number> {
    const cols = SECTION_COLUMN_MAP[sectionKey]
    const rows = (await dataSource.query(
      `SELECT \`${cols.versionCol}\` AS ver
       FROM \`care_visit_workspace\`
       WHERE \`org_id\` = ? AND \`cdr_visit_id\` = ? AND \`deactivated_at\` IS NULL
       LIMIT 1`,
      [orgId, cdrVisitId],
    )) as Array<{ ver?: unknown }>
    const ver = rows[0]?.ver
    return typeof ver === 'number' ? ver : Number(ver ?? 0)
  }

  return {
    async resolveLiveVisit(orgId, patientSlug, visitSlug) {
      return resolveLiveVisitWithManager(dataSource.manager, orgId, patientSlug, visitSlug)
    },

    async findWorkspace(orgId, cdrVisitId) {
      const row = await dataSource.getRepository(CareVisitWorkspace).findOne({
        where: { orgId, cdrVisitId, deactivatedAt: IsNull() },
      })
      return row == null ? null : toWorkspaceRow(row)
    },

    async findPriorEvaluationContext(
      orgId,
      patientId,
      currentVisitId,
      currentAnchorAt,
    ): Promise<PriorEvaluationContextRow | null> {
      if (currentAnchorAt == null) return null
      const keys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
      const placeholders = keys.map(() => '?').join(', ')
      const rows = (await dataSource.query(
        `SELECT
           v.slug AS visitSlug,
           v.visit_anchor_date AS visitAnchorDate,
           v.visit_anchor_at AS visitAnchorAt,
           l.time_zone AS locationTimeZone,
           w.results_outcome AS resultsOutcome,
           w.style_selection AS styleSelection,
           w.coverage_presentation AS coveragePresentation
         FROM care_visit_workspace w
         INNER JOIN cdr_visit v ON v.id = w.cdr_visit_id
         INNER JOIN cdr_appointment_type at ON at.id = v.appointment_type_id
         LEFT JOIN location l ON l.id = v.location_id
         WHERE w.org_id = ?
           AND w.deactivated_at IS NULL
           AND v.org_id = ?
           AND v.patient_id = ?
           AND v.deactivated_at IS NULL
           AND v.id <> ?
           AND at.org_id = ?
           AND at.deactivated_at IS NULL
           AND at.quiver_appointment_type_key IN (${placeholders})
           AND v.visit_anchor_at IS NOT NULL
           AND v.visit_anchor_at < ?
           AND (
             w.results_outcome IS NOT NULL
             OR w.style_selection IS NOT NULL
             OR w.coverage_presentation IS NOT NULL
           )
         ORDER BY v.visit_anchor_at DESC, v.id DESC
         LIMIT 1`,
        [orgId, orgId, patientId, currentVisitId, orgId, ...keys, currentAnchorAt],
      )) as Array<Record<string, unknown>>

      const first = rows[0]
      if (first == null) return null
      return {
        visitSlug: String(first.visitSlug),
        visitDate: resolveVisitCalendarDate(
          first.visitAnchorDate,
          first.visitAnchorAt,
          typeof first.locationTimeZone === 'string' ? first.locationTimeZone : null,
        ),
        resultsOutcome: parseJsonCell(first.resultsOutcome),
        styleSelection: parseJsonCell(first.styleSelection),
        coveragePresentation: parseJsonCell(first.coveragePresentation),
      }
    },

    async listPriorReferralHoldCandidates(
      orgId,
      patientId,
      currentVisitId,
      currentAnchorAt,
    ): Promise<PriorReferralHoldCandidatePage> {
      return listPriorReferralHoldCandidatesWithManager(
        dataSource.manager,
        orgId,
        patientId,
        currentVisitId,
        currentAnchorAt,
      )
    },

    async hasLaterVisitTakenPlace(orgId, liveVisit, now = new Date()) {
      return hasLaterVisitTakenPlaceWithManager(dataSource.manager, orgId, liveVisit, now)
    },

    async resolveActorDisplayNames(userIds) {
      return resolveActorDisplayNames(dataSource, userIds)
    },

    async upsertSectionAtomic(
      params: UpsertSectionAtomicParams,
      beforeCommit: (ctx: UpsertBeforeCommitContext) => Promise<void>,
    ): Promise<UpsertSectionAtomicResult> {
      if (!CARE_VISIT_WORKSPACE_SECTION_KEYS.includes(params.sectionKey)) {
        throw new Error(`Unsupported section key: ${String(params.sectionKey)}`)
      }
      const cols = SECTION_COLUMN_MAP[params.sectionKey]
      let resolvedVisitId: string | null = null

      try {
        return await dataSource.transaction(async (em): Promise<UpsertSectionAtomicResult> => {
          const liveVisit = await resolveLiveVisitWithManager(
            em,
            params.orgId,
            params.patientSlug,
            params.visitSlug,
          )
          if (liveVisit == null) return { kind: 'not_found' }
          resolvedVisitId = liveVisit.visitId

          const existing = await em.getRepository(CareVisitWorkspace).findOne({
            where: { orgId: params.orgId, cdrVisitId: liveVisit.visitId, deactivatedAt: IsNull() },
          })
          const existingRow = existing == null ? null : toWorkspaceRow(existing)
          const existingCell = existingRow?.sections[params.sectionKey] ?? null
          const currentVersion = existingCell?.version ?? 0
          if (params.expectedVersion !== currentVersion) {
            return { kind: 'version_conflict', sectionKey: params.sectionKey, currentVersion }
          }

          let payloadToStore = params.payload
          let meta: TransitionMeta = {}
          if (params.validateTransition != null) {
            const decision = await params.validateTransition({
              previousRaw: existingCell?.raw ?? null,
              otherSectionsRaw: {
                intakeReview: existingRow?.sections.intakeReview.raw ?? null,
                resultsOutcome: existingRow?.sections.resultsOutcome.raw ?? null,
              },
              getHasLaterVisitTakenPlace: () =>
                hasLaterVisitTakenPlaceWithManager(
                  em,
                  params.orgId,
                  liveVisit,
                  params.now ?? new Date(),
                ),
              getActivePriorHoldVisitSlug: async () => {
                const priorHoldPage = await listPriorReferralHoldCandidatesWithManager(
                  em,
                  params.orgId,
                  liveVisit.patientId,
                  liveVisit.visitId,
                  liveVisit.visitAnchorAt,
                )
                return (
                  deriveActivePriorReferralHold(
                    priorHoldPage.candidates,
                    CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
                    CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
                    undefined,
                    { truncated: priorHoldPage.truncated },
                  ).activePriorReferralHold?.visitSlug ?? null
                )
              },
              verifyPatientIntakeSnapshot: (snapshotSlug, snapshotVersion) =>
                verifyPatientIntakeSnapshotWithManager(em, {
                  orgId: params.orgId,
                  patientId: liveVisit.patientId,
                  snapshotSlug,
                  snapshotVersion,
                }),
              resolveActorDisplayNames: (userIds) =>
                resolveActorDisplayNamesWithManager(em, userIds),
            })
            if (decision.kind === 'rejected') {
              return {
                kind: 'transition_rejected',
                status: decision.status,
                code: decision.code,
                message: decision.message,
              }
            }
            if (decision.payloadToStore !== undefined) {
              payloadToStore = decision.payloadToStore
            }
            meta = {
              storedPayload: payloadToStore,
              ...(decision.referralTransition != null
                ? { referralTransition: decision.referralTransition }
                : {}),
              ...(decision.clearedPriorHoldVisitSlug != null
                ? { clearedPriorHoldVisitSlug: decision.clearedPriorHoldVisitSlug }
                : {}),
            }
          }

          const jsonPayload = JSON.stringify(payloadToStore)

          if (existing == null) {
            return insertFirstSection(
              em,
              cols,
              params,
              liveVisit.visitId,
              jsonPayload,
              meta,
              testHooks,
              beforeCommit,
            )
          }

          return updateExistingSection(em, cols, existing, params, jsonPayload, meta, beforeCommit)
        })
      } catch (err) {
        if (err instanceof ConflictRollbackSentinel && resolvedVisitId != null) {
          // Read outside the rolled-back transaction to avoid InnoDB REPEATABLE READ stale snapshots.
          const currentVersion = await readCommittedSectionVersion(
            params.orgId,
            resolvedVisitId,
            params.sectionKey,
          )
          return {
            kind: 'version_conflict',
            sectionKey: params.sectionKey,
            currentVersion,
          }
        }
        throw err
      }
    },
  }
}
