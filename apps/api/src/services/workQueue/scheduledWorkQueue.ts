import { DEFINITION_VERSION } from '@quiver/definitions'
import { generateSlug, SCHEDULED_WORK_KINDS } from '@quiver/types'
import type { OperatorBackgroundWorkItem, ScheduledWorkResultCounts } from '@quiver/types'
import { In, type DataSource, type EntityManager } from 'typeorm'
import { getAuthSystemAuditOrgId, getCommitSha, getEnvName } from '../../config/env'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import type {
  ScheduledWorkItemResponse,
  ScheduledWorkKind,
  VisitDateRecomputePayload,
} from '@quiver/types'
import { ScheduledWorkItem } from '../../entities/ScheduledWorkItem'
import { Org } from '../../entities/Org'
import {
  WORK_QUEUE_HEARTBEAT_STALE_MS,
  WORK_QUEUE_MAX_INTERRUPTIONS,
  WORK_QUEUE_ORPHAN_LEASE_MS,
  coalesceVisitDatePayload,
  parseVisitDatePayload,
  sanitizeWorkErrorCode,
  COHORT_RECOMPUTE_WORK_KIND,
  type CohortRecomputePayload,
} from './scheduledWorkPayload'
import { affectedRows } from '../../util/affectedRows'
import { releaseOrgIngestLease } from '../cdr/orgIngestLease'
import { cohortRecomputeInstant } from '../rpt/cohortRecomputeClock'
import {
  lockHeldBy,
  readCohortRecomputeLock,
  releaseCohortRecomputeLock,
} from '../rpt/cohortRecomputeLock'
import { systemAuditIdentity, writeCohortCompletionIfAbsent } from '../rpt/cohortRecomputeAudit'
import {
  failedCompletionFromPayload,
  parseCohortPayload,
  parsePayloadJson,
} from '../rpt/cohortRecomputeRun'

export { COHORT_RECOMPUTE_WORK_KIND }

export type EnqueueScheduledWorkInput = {
  orgId: number
  kind: ScheduledWorkKind
  payload: VisitDateRecomputePayload | Record<string, never>
  requestedByUserId?: number | null
  /**
   * Follow-on origin stored on a visit-date row. The handler copies it onto
   * the planner rebuild. It is not read from the request body.
   */
  precomputeOrigin?: VcpPrecomputeOrigin | null
  /** Set from the session when an operator is impersonating. Never from a request body. */
  actingAsUserId?: number | null
  /** Interruptions already recorded. A fresh enqueue is 0. */
  attempt?: number
  now?: Date
  /**
   * Job enqueues (interrupt successor, handler follow-on) record a system audit row.
   * HTTP callers pass false and write `req.audit.log` themselves.
   */
  recordJobAudit?: boolean
}

type WorkRow = {
  id: number
  slug: string
  orgId: number
  kind: string
  payloadJson: unknown
  status: string
  attempt: number
  outcome: string | null
  availableAt: Date | string
  claimedAt: Date | string | null
  finishedAt: Date | string | null
  requestedByUserId: number | null
  holder: string | null
  origin: string | null
  actingAsUserId: number | null
}

function asDate(value: Date | string | null): Date | null {
  if (value == null) return null
  return value instanceof Date ? value : new Date(value)
}

function toResponse(row: WorkRow): ScheduledWorkItemResponse {
  const availableAt = asDate(row.availableAt) ?? new Date()
  const claimedAt = asDate(row.claimedAt)
  const finishedAt = asDate(row.finishedAt)
  return {
    slug: row.slug,
    kind: row.kind as ScheduledWorkKind,
    status: row.status as ScheduledWorkItemResponse['status'],
    outcome: row.outcome,
    attempt: row.attempt,
    availableAt: availableAt.toISOString(),
    claimedAt: claimedAt?.toISOString() ?? null,
    finishedAt: finishedAt?.toISOString() ?? null,
  }
}

export const VCP_PRECOMPUTE_ORIGINS = [
  'timezone-save',
  'operator',
  'operator-follow-on',
  'concession-mapping',
  'concession-mapping-reconcile',
  'mapping-change',
] as const

export type VcpPrecomputeOrigin = (typeof VCP_PRECOMPUTE_ORIGINS)[number]

export function isVcpPrecomputeOrigin(value: unknown): value is VcpPrecomputeOrigin {
  return (VCP_PRECOMPUTE_ORIGINS as readonly unknown[]).includes(value)
}

const ROW_SELECT = `
  id, slug, org_id AS orgId, kind, payload_json AS payloadJson, status, attempt,
  outcome, available_at AS availableAt, claimed_at AS claimedAt,
  finished_at AS finishedAt, requested_by_user_id AS requestedByUserId, holder,
  origin, acting_as_user_id AS actingAsUserId
`

/**
 * Insert or coalesce the single pending row for this org and kind.
 * One statement so two API tasks cannot both insert.
 */
type WorkDb = {
  query: (sql: string, parameters?: unknown[]) => Promise<unknown>
}

function opensOwnTransaction(db: WorkDb): db is DataSource {
  return typeof (db as DataSource).transaction === 'function' && !('queryRunner' in db)
}

export type PrecomputeTuple = {
  origin: string | null
  requestedByUserId: number | null
  actingAsUserId: number | null
}

const MAPPING_ORIGINS = new Set(['concession-mapping', 'concession-mapping-reconcile'])
const DISPLACING_ORIGINS = new Set([
  'operator',
  'timezone-save',
  'operator-follow-on',
  'mapping-change',
])

/**
 * Take the incoming origin, requester and acting-as together, or keep all three.
 * The pending values are the row before this enqueue's update.
 */
export function takeIncomingPrecomputeTuple(
  pending: PrecomputeTuple,
  incoming: PrecomputeTuple,
): boolean {
  if (pending.requestedByUserId == null) return true
  return (
    pending.origin != null &&
    MAPPING_ORIGINS.has(pending.origin) &&
    incoming.origin != null &&
    DISPLACING_ORIGINS.has(incoming.origin)
  )
}

export async function enqueueScheduledWork(
  dataSource: WorkDb,
  input: EnqueueScheduledWorkInput,
): Promise<ScheduledWorkItemResponse> {
  if (input.kind === 'vcp.precompute') {
    throw new Error('vcp.precompute is inserted only by enqueueVcpPrecompute')
  }
  return insertScheduledWork(dataSource, input)
}

/** The only insert of `vcp.precompute`. Origin is a column, never a payload key. */
export async function enqueueVcpPrecompute(
  dataSource: WorkDb,
  input: {
    orgId: number
    origin: VcpPrecomputeOrigin
    requestedByUserId: number | null
    actingAsUserId?: number | null
    recordJobAudit?: boolean
    now?: Date
  },
): Promise<ScheduledWorkItemResponse> {
  if (!isVcpPrecomputeOrigin(input.origin)) {
    throw new Error('refused vcp.precompute origin')
  }
  const work: EnqueueScheduledWorkInput = {
    orgId: input.orgId,
    kind: 'vcp.precompute',
    payload: {},
    requestedByUserId: input.requestedByUserId,
    actingAsUserId: input.actingAsUserId ?? null,
    precomputeOrigin: input.origin,
    recordJobAudit: input.recordJobAudit,
    now: input.now,
  }
  if (opensOwnTransaction(dataSource)) {
    return dataSource.transaction((em: EntityManager) => insertScheduledWork(em, work))
  }
  return insertScheduledWork(dataSource, work)
}

async function insertPrecomputeTuple(
  dataSource: WorkDb,
  input: EnqueueScheduledWorkInput,
  now: Date,
  attempt: number,
  payload: string,
  slug: string,
): Promise<ScheduledWorkItemResponse> {
  await dataSource.query(
    `
    INSERT INTO scheduled_work_item (
      slug, org_id, kind, payload_json, status, available_at, attempt,
      requested_by_user_id, origin, acting_as_user_id
    ) VALUES (?, ?, ?, CAST(? AS JSON), 'pending', ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      payload_json = VALUES(payload_json),
      attempt = GREATEST(attempt, VALUES(attempt)),
      available_at = VALUES(available_at)
    `,
    [
      slug,
      input.orgId,
      input.kind,
      payload,
      now,
      attempt,
      input.requestedByUserId ?? null,
      input.precomputeOrigin ?? null,
      input.actingAsUserId ?? null,
    ],
  )
  const rows = (await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item
      WHERE org_id = ? AND kind = ? AND status = 'pending'
      LIMIT 1
      FOR UPDATE`,
    [input.orgId, input.kind],
  )) as WorkRow[]
  const row = rows[0]
  if (row == null) {
    throw new Error('vcp.precompute pending row missing after insert')
  }
  if (row.slug !== slug) {
    const incoming: PrecomputeTuple = {
      origin: input.precomputeOrigin ?? null,
      requestedByUserId: input.requestedByUserId ?? null,
      actingAsUserId: input.actingAsUserId ?? null,
    }
    const pending: PrecomputeTuple = {
      origin: row.origin,
      requestedByUserId: row.requestedByUserId,
      actingAsUserId: row.actingAsUserId,
    }
    if (takeIncomingPrecomputeTuple(pending, incoming)) {
      await dataSource.query(
        `
        UPDATE scheduled_work_item
           SET origin = ?, requested_by_user_id = ?, acting_as_user_id = ?
         WHERE id = ?
        `,
        [incoming.origin, incoming.requestedByUserId, incoming.actingAsUserId, row.id],
      )
      row.origin = incoming.origin
      row.requestedByUserId = incoming.requestedByUserId
      row.actingAsUserId = incoming.actingAsUserId
    }
  }
  return toResponse(row)
}

async function insertScheduledWork(
  dataSource: WorkDb,
  input: EnqueueScheduledWorkInput,
): Promise<ScheduledWorkItemResponse> {
  const now = input.now ?? new Date()
  const attempt = input.attempt ?? 0
  const payload = JSON.stringify(input.payload)

  if (attempt >= WORK_QUEUE_MAX_INTERRUPTIONS) {
    const code = sanitizeWorkErrorCode('attempt_limit')
    const failedPayload = JSON.stringify(await attemptLimitPayload(dataSource, input))
    const updated = await dataSource.query(
      `
      UPDATE scheduled_work_item
        SET payload_json = CAST(? AS JSON), status = 'failed', outcome = 'attempt_limit',
            last_error = ?, finished_at = ?, attempt = ?
        WHERE org_id = ? AND kind = ? AND status = 'pending'
      `,
      [failedPayload, code, now, attempt, input.orgId, input.kind],
    )
    const affected = affectedRows(updated)
    if (affected === 0) {
      const slug = generateSlug()
      await dataSource.query(
        `
        INSERT INTO scheduled_work_item (
          slug, org_id, kind, payload_json, status, available_at, finished_at,
          attempt, last_error, requested_by_user_id, outcome
        ) VALUES (?, ?, ?, CAST(? AS JSON), 'failed', ?, ?, ?, ?, ?, 'attempt_limit')
        `,
        [
          slug,
          input.orgId,
          input.kind,
          failedPayload,
          now,
          now,
          attempt,
          code,
          input.requestedByUserId ?? null,
        ],
      )
    }
    const failed = await dataSource.query(
      `SELECT ${ROW_SELECT} FROM scheduled_work_item
        WHERE org_id = ? AND kind = ? AND outcome = 'attempt_limit'
        ORDER BY id DESC LIMIT 1`,
      [input.orgId, input.kind],
    )
    return toResponse((failed as WorkRow[])[0]!)
  }

  const slug = generateSlug()
  if (input.kind === 'vcp.precompute') {
    const response = await insertPrecomputeTuple(dataSource, input, now, attempt, payload, slug)
    if (input.recordJobAudit !== false) {
      await auditEnqueue(dataSource as DataSource, input, response.slug)
    }
    return response
  }
  await dataSource.query(
    `
    INSERT INTO scheduled_work_item (
      slug, org_id, kind, payload_json, status, available_at, attempt,
      requested_by_user_id, origin, acting_as_user_id
    ) VALUES (?, ?, ?, CAST(? AS JSON), 'pending', ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      payload_json = CASE
        WHEN kind = 'vcp.recompute_visit_dates' AND (
          JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.scope')) = 'org'
          OR JSON_UNQUOTE(JSON_EXTRACT(VALUES(payload_json), '$.scope')) = 'org'
        ) THEN CAST('{"scope":"org"}' AS JSON)
        WHEN kind = 'vcp.recompute_visit_dates' THEN JSON_OBJECT(
          'scope', 'locations',
          'locationSlugs', JSON_MERGE_PRESERVE(
            IFNULL(JSON_EXTRACT(payload_json, '$.locationSlugs'), JSON_ARRAY()),
            IFNULL(JSON_EXTRACT(VALUES(payload_json), '$.locationSlugs'), JSON_ARRAY())
          )
        )
        ELSE payload_json
      END,
      attempt = GREATEST(attempt, VALUES(attempt)),
      available_at = VALUES(available_at),
      -- requester, origin and acting-as are one first-writer tuple; keep requested_by_user_id last.
      origin = IF(requested_by_user_id IS NULL, VALUES(origin), origin),
      acting_as_user_id = IF(requested_by_user_id IS NULL, VALUES(acting_as_user_id), acting_as_user_id),
      requested_by_user_id = COALESCE(requested_by_user_id, VALUES(requested_by_user_id))
    `,
    [
      slug,
      input.orgId,
      input.kind,
      payload,
      now,
      attempt,
      input.requestedByUserId ?? null,
      input.precomputeOrigin ?? null,
      input.actingAsUserId ?? null,
    ],
  )

  const rows = await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item
      WHERE org_id = ? AND kind = ? AND status = 'pending'
      LIMIT 1`,
    [input.orgId, input.kind],
  )
  const response = toResponse((rows as WorkRow[])[0]!)
  if (input.recordJobAudit !== false) {
    await auditEnqueue(dataSource as DataSource, input, response.slug)
  }
  return response
}

/** Location time-zone saves enqueue that location only. An unchanged zone does not. */
async function attemptLimitPayload(
  dataSource: WorkDb,
  input: EnqueueScheduledWorkInput,
): Promise<EnqueueScheduledWorkInput['payload']> {
  if (input.kind !== 'vcp.recompute_visit_dates') return input.payload
  const pending = (await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item
      WHERE org_id = ? AND kind = ? AND status = 'pending'
      LIMIT 1`,
    [input.orgId, input.kind],
  )) as WorkRow[]
  const row = pending[0]
  if (row == null) return input.payload
  const current = parseVisitDatePayload(
    typeof row.payloadJson === 'string' ? JSON.parse(row.payloadJson) : row.payloadJson,
  )
  return coalesceVisitDatePayload(current, parseVisitDatePayload(input.payload))
}

export async function enqueueLocationTimeZoneChange(
  dataSource: WorkDb,
  input: {
    orgId: number
    locationSlug: string
    previousTimeZone: string | null
    nextTimeZone: string | null
    requestedByUserId: number | null
    actingAsUserId?: number | null
    recordJobAudit?: boolean
  },
): Promise<ScheduledWorkItemResponse | null> {
  if (input.previousTimeZone === input.nextTimeZone) return null
  return enqueueScheduledWork(dataSource, {
    orgId: input.orgId,
    kind: 'vcp.recompute_visit_dates',
    payload: { scope: 'locations', locationSlugs: [input.locationSlug] },
    requestedByUserId: input.requestedByUserId,
    actingAsUserId: input.actingAsUserId ?? null,
    precomputeOrigin: 'timezone-save',
    recordJobAudit: input.recordJobAudit,
  })
}

async function auditEnqueue(
  dataSource: DataSource,
  input: EnqueueScheduledWorkInput,
  slug: string,
): Promise<void> {
  try {
    await appendAuditEvent(dataSource, {
      action: 'scheduled_work.enqueue',
      actorUserId: input.requestedByUserId ?? null,
      actorOrgId: getAuthSystemAuditOrgId(),
      effectiveOrgId: input.orgId,
      resourceType: 'scheduled_work_item',
      resourceId: input.orgId,
      details: { kind: input.kind, slug, attempt: input.attempt ?? 0 },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/work-queue',
      requestMethod: 'JOB',
    })
  } catch {
    console.error(`[work-queue] org=${input.orgId} kind=${input.kind} enqueue-audit-failed`)
  }
}

function openRank(status: string): number {
  if (status === 'running') return 2
  if (status === 'pending') return 1
  return 0
}

export async function listScheduledWorkForOrg(
  dataSource: DataSource,
  orgId: number,
): Promise<ScheduledWorkItemResponse[]> {
  const repo = dataSource.getRepository(ScheduledWorkItem)
  const openRows = await repo.find({
    where: { orgId, status: In(['pending', 'running']) },
    order: { id: 'DESC' },
  })
  const byKind = new Map<string, ScheduledWorkItem>()
  for (const row of openRows) {
    const existing = byKind.get(row.kind)
    if (existing == null || openRank(row.status) > openRank(existing.status)) {
      byKind.set(row.kind, row)
    }
  }
  for (const kind of SCHEDULED_WORK_KINDS) {
    if (byKind.has(kind)) continue
    const latest = await repo.findOne({
      where: { orgId, kind, status: In(['succeeded', 'failed', 'interrupted']) },
      order: { id: 'DESC' },
    })
    if (latest != null) byKind.set(kind, latest)
  }
  return [...byKind.values()].map((row) =>
    toResponse({
      id: row.id,
      slug: row.slug,
      orgId: row.orgId,
      kind: row.kind,
      payloadJson: row.payloadJson,
      status: row.status,
      attempt: row.attempt,
      outcome: row.outcome,
      availableAt: row.availableAt,
      claimedAt: row.claimedAt,
      finishedAt: row.finishedAt,
      requestedByUserId: row.requestedByUserId,
      holder: row.holder,
      origin: row.origin,
      actingAsUserId: row.actingAsUserId,
    }),
  )
}

const OPERATOR_LOG_TERMINAL_LIMIT = 100

function readResultCounts(raw: unknown): ScheduledWorkResultCounts | null {
  if (raw == null) return null
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw) as unknown
    } catch {
      return null
    }
  }
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null
  return numericResultCounts(value as Record<string, number>)
}

function toOperatorItem(
  row: ScheduledWorkItem,
  org: { slug: string; name: string } | undefined,
): OperatorBackgroundWorkItem {
  const availableAt = row.availableAt instanceof Date ? row.availableAt : new Date(row.availableAt)
  const claimedAt =
    row.claimedAt == null
      ? null
      : row.claimedAt instanceof Date
        ? row.claimedAt
        : new Date(row.claimedAt)
  const finishedAt =
    row.finishedAt == null
      ? null
      : row.finishedAt instanceof Date
        ? row.finishedAt
        : new Date(row.finishedAt)
  return {
    slug: row.slug,
    orgSlug: org?.slug ?? '',
    orgName: org?.name ?? '',
    kind: row.kind,
    status: row.status,
    outcome: row.outcome,
    attempt: row.attempt,
    availableAt: availableAt.toISOString(),
    claimedAt:
      claimedAt == null || Number.isNaN(claimedAt.getTime()) ? null : claimedAt.toISOString(),
    finishedAt:
      finishedAt == null || Number.isNaN(finishedAt.getTime()) ? null : finishedAt.toISOString(),
    lastError: row.lastError,
    resultCounts: readResultCounts(row.resultCounts),
  }
}

/**
 * Every open row, plus the newest terminal rows. An old deferred pending row
 * stays in the log after newer finished work.
 */
export async function listOperatorBackgroundWork(
  dataSource: DataSource,
): Promise<OperatorBackgroundWorkItem[]> {
  const repo = dataSource.getRepository(ScheduledWorkItem)
  const openRows = await repo.find({
    where: { status: In(['pending', 'running']) },
    order: { id: 'DESC' },
  })
  const terminalRows = await repo.find({
    where: { status: In(['succeeded', 'failed', 'interrupted']) },
    order: { id: 'DESC' },
    take: OPERATOR_LOG_TERMINAL_LIMIT,
  })
  const byId = new Map<number, ScheduledWorkItem>()
  for (const row of [...openRows, ...terminalRows]) byId.set(row.id, row)
  const orgIds = [...new Set([...byId.values()].map((row) => row.orgId))]
  const orgs =
    orgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(orgIds) },
          select: ['id', 'slug', 'name'],
        })
  const orgById = new Map(orgs.map((org) => [org.id, { slug: org.slug, name: org.name }]))
  return [...byId.values()]
    .sort((a, b) => b.id - a.id)
    .map((row) => toOperatorItem(row, orgById.get(row.orgId)))
}

export type ClaimedWorkItem = {
  id: number
  slug: string
  orgId: number
  kind: ScheduledWorkKind
  payload: unknown
  attempt: number
  requestedByUserId: number | null
  origin: string | null
  actingAsUserId: number | null
}

export async function listDuePendingWork(
  dataSource: DataSource,
  now: Date,
  limit = 8,
  filter?: { kind?: string; excludeKinds?: readonly string[]; orgIds?: readonly number[] },
): Promise<ClaimedWorkItem[]> {
  const params: unknown[] = [now]
  let kindSql = ''
  if (filter?.kind != null) {
    kindSql = ' AND kind = ?'
    params.push(filter.kind)
  } else if (filter?.excludeKinds != null && filter.excludeKinds.length > 0) {
    kindSql = ` AND kind NOT IN (${filter.excludeKinds.map(() => '?').join(', ')})`
    params.push(...filter.excludeKinds)
  }
  if (filter?.orgIds != null) {
    if (filter.orgIds.length === 0) return []
    kindSql += ` AND org_id IN (${filter.orgIds.map(() => '?').join(', ')})`
    params.push(...filter.orgIds)
  }
  const rows = (await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item
      WHERE status = 'pending' AND available_at <= ?${kindSql}
      ORDER BY id ASC
      LIMIT ${Number(limit)}`,
    params,
  )) as WorkRow[]
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    kind: row.kind as ScheduledWorkKind,
    payload: typeof row.payloadJson === 'string' ? JSON.parse(row.payloadJson) : row.payloadJson,
    attempt: row.attempt,
    requestedByUserId: row.requestedByUserId,
    origin: row.origin ?? null,
    actingAsUserId: row.actingAsUserId ?? null,
  }))
}

/** Conditional update. Zero rows means another wake already claimed it. */
export async function markWorkRunning(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  holder: string,
  now: Date,
): Promise<boolean> {
  const updated = await dataSource.query(
    `
    UPDATE scheduled_work_item
      SET status = 'running', claimed_at = ?, heartbeat_at = ?, holder = ?, finished_at = NULL
      WHERE id = ? AND status = 'pending'
    `,
    [now, now, holder, item.id],
  )
  return affectedRows(updated) === 1
}

function numericResultCounts(
  counts: Record<string, number> | null,
): ScheduledWorkResultCounts | null {
  if (counts == null) return null
  const clean: ScheduledWorkResultCounts = {}
  for (const [key, value] of Object.entries(counts)) {
    if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value
  }
  return clean
}

export async function finishWorkItem(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  holder: string,
  status: 'succeeded' | 'failed',
  outcome: string,
  lastError: string | null,
  now: Date,
  resultCounts: Record<string, number> | null = null,
): Promise<boolean> {
  const counts = numericResultCounts(resultCounts)
  const updated = await dataSource.query(
    `
    UPDATE scheduled_work_item
      SET status = ?, outcome = ?, last_error = ?, finished_at = ?, result_counts = CAST(? AS JSON)
      WHERE id = ? AND holder = ? AND status = 'running'
    `,
    [
      status,
      outcome,
      lastError,
      now,
      counts == null ? null : JSON.stringify(counts),
      item.id,
      holder,
    ],
  )
  return affectedRows(updated) === 1
}

export async function interruptRunningForHolder(
  dataSource: DataSource,
  holder: string,
  outcome: 'shutdown' | 'stale_heartbeat',
  now: Date,
): Promise<void> {
  const rows = (await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item WHERE status = 'running' AND holder = ?`,
    [holder],
  )) as WorkRow[]
  await interruptRows(dataSource, rows, outcome, now)
}

export async function reclaimStaleRunningWork(dataSource: DataSource, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - WORK_QUEUE_HEARTBEAT_STALE_MS)
  const rows = (await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item
      WHERE status = 'running' AND heartbeat_at IS NOT NULL AND heartbeat_at < ?
        AND kind <> ?`,
    [cutoff, COHORT_RECOMPUTE_WORK_KIND],
  )) as WorkRow[]
  await interruptRows(dataSource, rows, 'stale_heartbeat', now)
  await reclaimCohortRunsWithoutHolder(dataSource, now)
}

/**
 * This kind does not wait six hours. A running row whose lock is missing,
 * expired, or owned by someone else is a terminal interrupt. Pending rows
 * stay for the worker, which fails them with lock_expired_before_start.
 */
async function reclaimCohortRunsWithoutHolder(dataSource: DataSource, now: Date): Promise<void> {
  const rows = (await dataSource.query(
    `SELECT ${ROW_SELECT} FROM scheduled_work_item WHERE status = 'running' AND kind = ?`,
    [COHORT_RECOMPUTE_WORK_KIND],
  )) as WorkRow[]
  const stale: WorkRow[] = []
  for (const row of rows) {
    const parsed = parseCohortPayload(row.payloadJson)
    if (parsed == null) {
      stale.push(row)
      continue
    }
    const lock = await readCohortRecomputeLock(dataSource, row.orgId)
    const held = lockHeldBy(lock, parsed.lockHolder, await cohortRecomputeInstant(dataSource))
    if (!held) stale.push(row)
  }
  await interruptRows(dataSource, stale, 'stale_heartbeat', now)
}

/** An interrupted planner rebuild is not queued again. The completion says it failed. */
async function recordInterruptedPrecompute(dataSource: DataSource, row: WorkRow): Promise<void> {
  const month = new Date().toISOString().slice(0, 7)
  const identity = systemAuditIdentity(
    row.orgId,
    row.requestedByUserId == null ? `vcp-precompute-interrupt:${getEnvName()}` : undefined,
    row.requestedByUserId,
    row.actingAsUserId,
  )
  await writeCohortCompletionIfAbsent(dataSource, row.orgId, identity, {
    runSlug: row.slug,
    from: month,
    to: month,
    orgId: row.orgId,
    oldVersion: DEFINITION_VERSION,
    newVersion: DEFINITION_VERSION,
    environment: getEnvName(),
    commitSha: getCommitSha(),
    outcome: 'failed',
    reason: 'interrupted',
    monthsVisited: 0,
    rowsDeleted: 0,
    rowsInserted: 0,
    start: 'manual',
  })
}

async function interruptRows(
  dataSource: DataSource,
  rows: WorkRow[],
  outcome: 'shutdown' | 'stale_heartbeat',
  now: Date,
): Promise<void> {
  const code = sanitizeWorkErrorCode(outcome)
  for (const row of rows) {
    if (row.kind === COHORT_RECOMPUTE_WORK_KIND) {
      await interruptCohortRecomputeRow(dataSource, row, now)
      continue
    }
    const nextAttempt = row.attempt + 1
    const leaseHolder = row.holder
    const updated = await dataSource.query(
      `
      UPDATE scheduled_work_item
        SET status = 'interrupted', outcome = ?, last_error = ?, finished_at = ?, attempt = ?
        WHERE id = ? AND status = 'running'
      `,
      [outcome, code, now, nextAttempt, row.id],
    )
    if (affectedRows(updated) !== 1) continue
    if (leaseHolder != null) {
      await releaseOrgIngestLease(dataSource, row.orgId, leaseHolder)
    }
    if (row.kind === 'vcp.precompute') {
      await recordInterruptedPrecompute(dataSource, row)
      console.log(
        `[work-queue] org=${row.orgId} kind=${row.kind} status=interrupted outcome=${outcome}`,
      )
      continue
    }
    const payload =
      row.kind === 'vcp.recompute_visit_dates'
        ? parseVisitDatePayload(
            typeof row.payloadJson === 'string' ? JSON.parse(row.payloadJson) : row.payloadJson,
          )
        : {}
    const origin = isVcpPrecomputeOrigin(row.origin) ? row.origin : null
    await enqueueScheduledWork(dataSource, {
      orgId: row.orgId,
      kind: row.kind as ScheduledWorkKind,
      payload,
      requestedByUserId: row.requestedByUserId,
      actingAsUserId: row.actingAsUserId,
      precomputeOrigin: origin,
      attempt: nextAttempt,
      now,
    })
    console.log(
      `[work-queue] org=${row.orgId} kind=${row.kind} status=interrupted outcome=${outcome}`,
    )
  }
}

/**
 * A crash after the lease insert and before the row is marked running leaves
 * a pending row and a lease with nothing to reclaim. Drop work-queue leases
 * that have no running row. Nightly precompute uses a different holder.
 */
export async function releaseOrphanWorkQueueLeases(
  dataSource: DataSource,
  now: Date,
): Promise<void> {
  const cutoff = new Date(now.getTime() - WORK_QUEUE_ORPHAN_LEASE_MS)
  await dataSource.query(
    `
    DELETE l FROM cdr_org_ingest_lease l
    LEFT JOIN scheduled_work_item w
      ON w.org_id = l.org_id AND w.holder = l.holder AND w.status = 'running'
    WHERE l.class = 'background'
      AND l.holder LIKE 'work-queue-%'
      AND w.id IS NULL
      AND l.acquired_at < ?
    `,
    [cutoff],
  )
}

export async function heartbeatRunningWork(
  dataSource: DataSource,
  holder: string,
  now: Date,
): Promise<void> {
  await dataSource.query(
    `UPDATE scheduled_work_item SET heartbeat_at = ? WHERE holder = ? AND status = 'running'`,
    [now, holder],
  )
}

/**
 * Terminal interrupt. No successor row. The cohort lock is released only when
 * the payload holder matches. A failed completion is written only when this
 * run has none yet.
 */
async function interruptCohortRecomputeRow(
  dataSource: DataSource,
  row: WorkRow,
  now: Date,
): Promise<void> {
  const code = sanitizeWorkErrorCode('interrupted')
  const updated = await dataSource.query(
    `
    UPDATE scheduled_work_item
      SET status = 'interrupted', outcome = 'interrupted', last_error = ?, finished_at = ?, attempt = ?
      WHERE id = ? AND status = 'running'
    `,
    [code, now, row.attempt + 1, row.id],
  )
  if (affectedRows(updated) !== 1) return
  const parsed = parseCohortPayload(row.payloadJson)
  if (parsed != null) {
    await releaseCohortRecomputeLock(dataSource, row.orgId, parsed.lockHolder)
    const failed = failedCompletionFromPayload(parsed, row.orgId, 'interrupted')
    await writeCohortCompletionIfAbsent(dataSource, row.orgId, failed.identity, failed.completion)
  }
  console.log(
    `[work-queue] org=${row.orgId} kind=${row.kind} status=interrupted outcome=interrupted`,
  )
}

export async function failPendingCohortRecompute(
  dataSource: DataSource,
  orgId: number,
  now: Date,
): Promise<{ slug: string; payload: unknown } | null> {
  const rows = (await dataSource.query(
    `
    SELECT id, slug, payload_json AS payloadJson
    FROM scheduled_work_item
    WHERE org_id = ? AND kind = ? AND status = 'pending'
    LIMIT 1
    `,
    [orgId, COHORT_RECOMPUTE_WORK_KIND],
  )) as Array<{ id: number; slug: string; payloadJson: unknown }>
  const row = rows[0]
  if (row == null) return null
  const updated = await dataSource.query(
    `
    UPDATE scheduled_work_item
      SET status = 'failed', outcome = 'lock_expired_before_start',
          last_error = 'lock_expired_before_start', finished_at = ?
      WHERE id = ? AND status = 'pending'
    `,
    [now, row.id],
  )
  if (affectedRows(updated) !== 1) return null
  return { slug: row.slug, payload: parsePayloadJson(row.payloadJson) }
}

export async function insertCohortRecomputeWork(
  dataSource: DataSource,
  input: {
    slug: string
    orgId: number
    requestedByUserId: number | null
    availableAt: Date
    payload: CohortRecomputePayload
  },
): Promise<void> {
  await dataSource.query(
    `
    INSERT INTO scheduled_work_item (
      slug, org_id, kind, payload_json, status, available_at, attempt, requested_by_user_id
    ) VALUES (?, ?, ?, CAST(? AS JSON), 'pending', ?, 0, ?)
    `,
    [
      input.slug,
      input.orgId,
      COHORT_RECOMPUTE_WORK_KIND,
      JSON.stringify(input.payload),
      input.availableAt,
      input.requestedByUserId,
    ],
  )
}

export { parseVisitDatePayload }
