import {
  NOAH_ES_ACTIVITY_FAILURES,
  isPracticeOrgTypeCode,
  noahEsActivityEffectLabel,
  noahEsActivityFailureLabel,
  noahEsActivityKindLabel,
  noahEsDataTypeLabel,
  requireNoahEsEhrSystem,
  type NoahEsActivityEffect,
  type NoahEsActivityFailure,
  type NoahEsActivityMatchBy,
  type NoahEsActivityNotice,
  type NoahEsActivityNoticeKind,
  type NoahEsActivityResponse,
  type NoahEsActivitySummary,
  type NoahEsActivityWindow,
  type NoahEsKnownActivityFailure,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import type { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { harvestRunSummary } from './NoahEsHarvestService'
import { NOAH_ES_EVENT_DRAIN_SOURCE_REF } from './noahEsEventConstants'
import { NoahEsNotPracticeError, NoahEsOrgNotFoundError } from './noahEsConnectionService'
import { TypeOrmNoahEsStore } from './noahEsStore'

const PAGE_CAP = 50
const CREATE_OUTCOMES = ['created', 'created_without_birth_date'] as const
const MATCH_OUTCOMES = ['guid', 'name', 'patient_no'] as const
const STORED_OUTCOMES = ['measure', 'capture_only'] as const
const PATIENT_EVENTS = ['PatientCreated', 'PatientUpdated'] as const
const ACTION_EVENTS = ['ActionCreated', 'ActionUpdated'] as const
const KNOWN_FAILURES: ReadonlyMap<string, NoahEsKnownActivityFailure> = new Map(
  NOAH_ES_ACTIVITY_FAILURES.filter(
    (code): code is NoahEsKnownActivityFailure => code !== 'other',
  ).map((code) => [code, code]),
)

const WINDOW_MS: Record<NoahEsActivityWindow, number> = {
  '1d': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
}

export class NoahEsActivityCursorError extends Error {
  constructor() {
    super('Invalid NOAH ES activity cursor')
    this.name = 'NoahEsActivityCursorError'
  }
}

type NoticeSource = {
  id: string
  eventType: string
  status: string
  outcome: string | null
  createdAt: Date
  resourceId: string | null
}

type ClassifiedNotice = {
  kind: NoahEsActivityNoticeKind
  effect: NoahEsActivityEffect
  matchBy: NoahEsActivityMatchBy | null
  failure: NoahEsActivityFailure | null
}

export function classifyNoahEsNotice(input: {
  eventType: string
  status: string
  outcome: string | null
}): ClassifiedNotice {
  const kind = noticeKind(input.eventType)
  const outcome = input.outcome ?? ''
  if (input.status === 'pending' || input.status === 'running') {
    return { kind, effect: 'waiting', matchBy: null, failure: null }
  }
  if (input.status === 'collapsed' || outcome === 'collapsed') {
    return { kind, effect: 'collapsed', matchBy: null, failure: null }
  }
  if (outcome === 'self_echo') {
    return { kind, effect: 'self_echo', matchBy: null, failure: null }
  }
  if (input.status === 'ignored') {
    return { kind, effect: 'ignored', matchBy: null, failure: null }
  }
  if (input.status === 'failed') {
    return { kind, effect: 'failed', matchBy: null, failure: failureCode(outcome) }
  }
  if (kind === 'patient_created' || kind === 'patient_updated') {
    if (isCreateOutcome(outcome)) {
      return { kind, effect: 'patient_added', matchBy: null, failure: null }
    }
    if (isMatchOutcome(outcome)) {
      return { kind, effect: 'chart_refreshed', matchBy: outcome, failure: null }
    }
  }
  if ((kind === 'action_created' || kind === 'action_updated') && outcome === 'measure') {
    return { kind, effect: 'measure', matchBy: null, failure: null }
  }
  if ((kind === 'action_created' || kind === 'action_updated') && outcome === 'capture_only') {
    return { kind, effect: 'capture_only', matchBy: null, failure: null }
  }
  if (kind === 'permissions' && outcome === 'grant_refresh') {
    return { kind, effect: 'grant_refresh', matchBy: null, failure: null }
  }
  return { kind, effect: 'ignored', matchBy: null, failure: null }
}

export async function readNoahEsEventActivity(input: {
  dataSource: DataSource
  orgSlug: string
  window: NoahEsActivityWindow
  cursor: string | null
  now?: () => Date
  pageSize?: number
  audit?: (event: { orgId: number; window: NoahEsActivityWindow }) => Promise<void>
}): Promise<NoahEsActivityResponse> {
  const store = new TypeOrmNoahEsStore(input.dataSource)
  const org = await store.findOrgBySlug(input.orgSlug)
  if (org == null) throw new NoahEsOrgNotFoundError()
  if (!isPracticeOrgTypeCode(org.type)) throw new NoahEsNotPracticeError()
  const connection = await store.findConnectionByOrgId(org.id)
  const now = input.now?.() ?? new Date()
  const since = new Date(now.getTime() - WINDOW_MS[input.window])
  if (connection == null) {
    await input.audit?.({ orgId: org.id, window: input.window })
    return emptyActivity(input.window)
  }
  const cursor = input.cursor == null ? null : decodeCursor(input.cursor)
  const pageSize = clampPageSize(input.pageSize)
  const firstSessions = await loadFirstSessions(input.dataSource, org.id, since)
  const [summary, collapses, page] = await Promise.all([
    loadSummary(input.dataSource, org.id, connection.id, since, firstSessions.length),
    loadCollapses(input.dataSource, org.id, since),
    loadPage(input.dataSource, org.id, connection.id, since, cursor, pageSize, firstSessions),
  ])
  await input.audit?.({ orgId: org.id, window: input.window })
  return {
    window: input.window,
    summary,
    collapses,
    notices: page.notices,
    nextCursor: page.nextCursor,
  }
}

function emptyActivity(window: NoahEsActivityWindow): NoahEsActivityResponse {
  return {
    window,
    summary: emptySummary(),
    collapses: [],
    notices: [],
    nextCursor: null,
  }
}

function emptySummary(): NoahEsActivitySummary {
  return {
    patientsAdded: 0,
    chartsRefreshed: 0,
    sessionsFirstStored: 0,
    measureNotices: 0,
    captureOnlyNotices: 0,
    collapsedNotices: 0,
    selfEchoNotices: 0,
    grantRefreshes: 0,
    failed: [],
    waiting: 0,
  }
}

async function loadSummary(
  dataSource: DataSource,
  orgId: number,
  connectionId: number,
  since: Date,
  sessionsFirstStored: number,
): Promise<NoahEsActivitySummary> {
  const summary = emptySummary()
  const [groups, added, refreshed, waiting] = await Promise.all([
    queryRows<{ event_type: string; status: string; outcome: string | null; n: unknown }>(
      dataSource,
      `SELECT event_type, status, outcome, COUNT(*) AS n
         FROM noah_es_event
        WHERE connection_id = ? AND created_at >= ?
        GROUP BY event_type, status, outcome`,
      [connectionId, since],
    ),
    countPatients(dataSource, orgId, connectionId, since, CREATE_OUTCOMES, null),
    countPatients(dataSource, orgId, connectionId, since, MATCH_OUTCOMES, CREATE_OUTCOMES),
    queryRows<{ n: unknown }>(
      dataSource,
      `SELECT COUNT(*) AS n FROM noah_es_event
        WHERE connection_id = ? AND status IN ('pending', 'running')`,
      [connectionId],
    ),
  ])
  const failures = new Map<NoahEsActivityFailure, number>()
  for (const group of groups) {
    const classified = classifyNoahEsNotice({
      eventType: group.event_type,
      status: group.status,
      outcome: group.outcome,
    })
    const n = asCount(group.n)
    if (classified.effect === 'measure') summary.measureNotices += n
    else if (classified.effect === 'capture_only') summary.captureOnlyNotices += n
    else if (classified.effect === 'collapsed') summary.collapsedNotices += n
    else if (classified.effect === 'self_echo') summary.selfEchoNotices += n
    else if (classified.effect === 'grant_refresh') summary.grantRefreshes += n
    else if (classified.effect === 'failed' && classified.failure != null) {
      failures.set(classified.failure, (failures.get(classified.failure) ?? 0) + n)
    }
  }
  summary.patientsAdded = added
  summary.chartsRefreshed = refreshed
  summary.sessionsFirstStored = sessionsFirstStored
  summary.waiting = asCount(waiting[0]?.n)
  summary.failed = [...failures.entries()]
    .map(([outcome, count]) => ({
      outcome,
      label: noahEsActivityFailureLabel(outcome),
      count,
    }))
    .sort((left, right) => right.count - left.count || left.outcome.localeCompare(right.outcome))
  return summary
}

async function countPatients(
  dataSource: DataSource,
  orgId: number,
  connectionId: number,
  since: Date,
  outcomes: readonly string[],
  excludeOutcomes: readonly string[] | null,
): Promise<number> {
  const outcomeSql = placeholders(outcomes.length)
  const exclude =
    excludeOutcomes == null
      ? ''
      : `AND p.id NOT IN (
           SELECT px.id
             FROM noah_es_event ex
             INNER JOIN cdr_patient px
               ON px.org_id = ?
              AND px.noah_patient_guid = LOWER(ex.resource_id) COLLATE utf8mb4_unicode_ci
            WHERE ex.connection_id = ?
              AND ex.created_at >= ?
              AND ex.status = 'succeeded'
              AND ex.event_type IN (${placeholders(PATIENT_EVENTS.length)})
              AND ex.outcome IN (${placeholders(excludeOutcomes.length)})
         )`
  const params: unknown[] = [orgId, connectionId, since, ...PATIENT_EVENTS, ...outcomes]
  if (excludeOutcomes != null) {
    params.push(orgId, connectionId, since, ...PATIENT_EVENTS, ...excludeOutcomes)
  }
  const rows = await queryRows<{ resolved: unknown }>(
    dataSource,
    `SELECT COUNT(DISTINCT p.id) AS resolved
       FROM noah_es_event e
       LEFT JOIN cdr_patient p
         ON p.org_id = ?
        AND p.noah_patient_guid = LOWER(e.resource_id) COLLATE utf8mb4_unicode_ci
      WHERE e.connection_id = ?
        AND e.created_at >= ?
        AND e.status = 'succeeded'
        AND e.event_type IN (${placeholders(PATIENT_EVENTS.length)})
        AND e.outcome IN (${outcomeSql})
        ${exclude}`,
    params,
  )
  return asCount(rows[0]?.resolved)
}

async function loadCollapses(dataSource: DataSource, orgId: number, since: Date) {
  const rows = await queryRows<{
    status: string
    errors_summary: unknown
    started_at: unknown
  }>(
    dataSource,
    `SELECT status, errors_summary, started_at
       FROM cdr_ingestion_run
      WHERE org_id = ? AND source_ref = 'noah-es-collapse' AND started_at >= ?
      ORDER BY started_at DESC`,
    [orgId, since],
  )
  const collapses = []
  for (const row of rows) {
    const started = asDate(row.started_at)
    if (started == null) continue
    const harvest = harvestRunSummary({
      status: row.status,
      errorsSummary: parseJson(row.errors_summary),
    } as CdrIngestionRun)
    if (harvest == null) continue
    collapses.push({ startedAt: started.toISOString(), harvest })
  }
  return collapses
}

async function loadPage(
  dataSource: DataSource,
  orgId: number,
  connectionId: number,
  since: Date,
  cursor: { createdAt: Date; id: string } | null,
  pageSize: number,
  firstSessions: Array<{ sessionId: string; actionId: string }>,
): Promise<{ notices: NoahEsActivityNotice[]; nextCursor: string | null }> {
  const cursorSql = cursor == null ? '' : 'AND (created_at < ? OR (created_at = ? AND id < ?))'
  const params: unknown[] = [connectionId, since]
  if (cursor != null) params.push(cursor.createdAt, cursor.createdAt, cursor.id)
  params.push(pageSize + 1)
  const selected = await queryRows<{
    id: unknown
    event_type: string
    status: string
    outcome: string | null
    created_at: unknown
    resource_id: string | null
  }>(
    dataSource,
    `SELECT id, event_type, status, outcome, created_at, resource_id
       FROM noah_es_event
      WHERE connection_id = ?
        AND created_at >= ?
        ${cursorSql}
      ORDER BY created_at DESC, id DESC
      LIMIT ?`,
    params,
  )
  const sources = selected.flatMap((row) => {
    const createdAt = asDate(row.created_at)
    if (createdAt == null) return []
    return [
      {
        id: String(row.id),
        eventType: row.event_type,
        status: row.status,
        outcome: row.outcome,
        createdAt,
        resourceId: row.resource_id,
      } satisfies NoticeSource,
    ]
  })
  const page = sources.slice(0, pageSize)
  const firstAction = new Map(firstSessions.map((row) => [row.actionId, row.sessionId]))
  const oldest = await oldestStoredEvents(dataSource, connectionId, [...firstAction.keys()])
  const patients = await loadPatients(dataSource, orgId, page)
  const actions = await loadActions(dataSource, orgId, page)
  const notices = page.map((source) => toNotice(source, patients, actions, firstAction, oldest))
  const last = page.at(-1)
  const nextCursor =
    sources.length > pageSize && last != null ? encodeCursor(last.createdAt, last.id) : null
  return { notices, nextCursor }
}

function toNotice(
  source: NoticeSource,
  patients: Map<string, { slug: string; displayName: string }>,
  actions: Map<string, ActionHit>,
  firstAction: Map<string, string>,
  oldest: Map<string, string>,
): NoahEsActivityNotice {
  const classified = classifyNoahEsNotice(source)
  const actionId = actionResource(source)
  const action = actionId == null ? undefined : actions.get(actionId)
  const patientGuid = patientResource(source)
  const patient =
    action?.patient ?? (patientGuid == null ? null : (patients.get(patientGuid) ?? null))
  const firstSession =
    actionId != null &&
    firstAction.has(actionId) &&
    oldest.get(actionId) === source.id &&
    (classified.effect === 'measure' || classified.effect === 'capture_only')
  return {
    receivedAt: source.createdAt.toISOString(),
    kind: classified.kind,
    kindLabel: noahEsActivityKindLabel(classified.kind),
    effect: classified.effect,
    label: noahEsActivityEffectLabel(classified.effect, classified.matchBy, classified.failure),
    matchBy: classified.matchBy,
    failure: classified.failure,
    patient,
    dataTypeLabel: action == null ? null : noahEsDataTypeLabel(action.dataType, null),
    firstSessionFromNotice: firstSession,
  }
}

type ActionHit = {
  dataType: number | null
  patient: { slug: string; displayName: string }
}

async function loadPatients(
  dataSource: DataSource,
  orgId: number,
  page: NoticeSource[],
): Promise<Map<string, { slug: string; displayName: string }>> {
  const guids = [
    ...new Set(
      page.flatMap((source) => {
        const guid = patientResource(source)
        return guid == null ? [] : [guid]
      }),
    ),
  ]
  const found = new Map<string, { slug: string; displayName: string }>()
  if (guids.length === 0) return found
  const rows = await queryRows<{
    slug: string
    display_full_name: string | null
    given_name: string | null
    family_name: string | null
    noah_patient_guid: string
  }>(
    dataSource,
    `SELECT p.slug, p.display_full_name, p.given_name, p.family_name, p.noah_patient_guid
       FROM cdr_patient p
       INNER JOIN (
         SELECT noah_patient_guid, MIN(id) AS id
           FROM cdr_patient
          WHERE org_id = ? AND noah_patient_guid IN (${placeholders(guids.length)})
          GROUP BY noah_patient_guid
       ) picked ON picked.id = p.id`,
    [orgId, ...guids],
  )
  for (const row of rows) {
    found.set(row.noah_patient_guid.toLowerCase(), {
      slug: row.slug,
      displayName: personName(row),
    })
  }
  return found
}

async function loadActions(
  dataSource: DataSource,
  orgId: number,
  page: NoticeSource[],
): Promise<Map<string, ActionHit>> {
  const ids = [
    ...new Set(
      page.flatMap((source) => {
        const id = actionResource(source)
        return id == null ? [] : [id]
      }),
    ),
  ]
  const found = new Map<string, ActionHit>()
  if (ids.length === 0) return found
  const rows = await queryRows<{
    action_id: string
    data_type: unknown
    slug: string
    display_full_name: string | null
    given_name: string | null
    family_name: string | null
  }>(
    dataSource,
    `SELECT l.action_id, l.data_type, p.slug, p.display_full_name, p.given_name, p.family_name
       FROM noah_es_action_locator l
       INNER JOIN cdr_patient p ON p.id = l.patient_id AND p.org_id = l.org_id
      WHERE l.org_id = ? AND l.action_id IN (${placeholders(ids.length)})`,
    [orgId, ...ids],
  )
  for (const row of rows) {
    found.set(row.action_id, {
      dataType: asCountOrNull(row.data_type),
      patient: { slug: row.slug, displayName: personName(row) },
    })
  }
  return found
}

async function loadFirstSessions(
  dataSource: DataSource,
  orgId: number,
  since: Date,
): Promise<Array<{ sessionId: string; actionId: string }>> {
  const noahEs = requireNoahEsEhrSystem().code
  const rows = await queryRows<{ session_id: string; action_id: string }>(
    dataSource,
    `SELECT l.session_id, l.action_id
       FROM noah_es_action_locator l
       INNER JOIN (
         SELECT l1.session_id, MIN(l1.id) AS first_id
           FROM noah_es_action_locator l1
           INNER JOIN (
             SELECT session_id, MIN(created_at) AS first_at
               FROM noah_es_action_locator
              WHERE org_id = ?
                AND session_id IS NOT NULL
                AND session_id <> ''
              GROUP BY session_id
           ) earliest
             ON earliest.session_id = l1.session_id
            AND earliest.first_at = l1.created_at
          WHERE l1.org_id = ?
          GROUP BY l1.session_id
       ) picked ON picked.first_id = l.id
       INNER JOIN cdr_source_capture c
         ON c.org_id = l.org_id
        AND c.ehr_system = ?
        AND c.ehr_record_kind = 'patient_action'
        AND c.ehr_record_id = l.action_id
       INNER JOIN cdr_ingestion_run r
         ON r.id = c.first_run_id
        AND r.source_ref = ?
      WHERE l.org_id = ?
        AND l.created_at >= ?
        AND c.id = (
          SELECT MIN(c2.id)
            FROM cdr_source_capture c2
           WHERE c2.org_id = l.org_id
             AND c2.ehr_system = ?
             AND c2.ehr_record_kind = 'patient_action'
             AND c2.ehr_record_id = l.action_id
        )`,
    [orgId, orgId, noahEs, NOAH_ES_EVENT_DRAIN_SOURCE_REF, orgId, since, noahEs],
  )
  return rows.map((row) => ({ sessionId: row.session_id, actionId: row.action_id }))
}

async function oldestStoredEvents(
  dataSource: DataSource,
  connectionId: number,
  actionIds: string[],
): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  if (actionIds.length === 0) return found
  const rows = await queryRows<{ action_id: string; event_id: unknown }>(
    dataSource,
    `SELECT LOWER(resource_id) AS action_id, MIN(id) AS event_id
       FROM noah_es_event
      WHERE connection_id = ?
        AND status = 'succeeded'
        AND event_type IN (${placeholders(ACTION_EVENTS.length)})
        AND outcome IN (${placeholders(STORED_OUTCOMES.length)})
        AND LOWER(resource_id) IN (${placeholders(actionIds.length)})
      GROUP BY LOWER(resource_id)`,
    [connectionId, ...ACTION_EVENTS, ...STORED_OUTCOMES, ...actionIds],
  )
  for (const row of rows) found.set(row.action_id, String(row.event_id))
  return found
}

function patientResource(source: NoticeSource): string | null {
  if (source.eventType !== 'PatientCreated' && source.eventType !== 'PatientUpdated') return null
  const guid = source.resourceId?.trim().toLowerCase() ?? ''
  return guid.length === 0 ? null : guid
}

function actionResource(source: NoticeSource): string | null {
  if (source.eventType !== 'ActionCreated' && source.eventType !== 'ActionUpdated') return null
  const id = source.resourceId?.trim().toLowerCase() ?? ''
  return id.length === 0 ? null : id
}

function personName(row: {
  display_full_name: string | null
  given_name: string | null
  family_name: string | null
}): string {
  const full = row.display_full_name?.trim() ?? ''
  if (full.length > 0) return full
  const joined = [row.given_name, row.family_name]
    .filter((part) => part != null && part.trim() !== '')
    .join(' ')
  return joined.length > 0 ? joined : 'Patient'
}

function noticeKind(eventType: string): NoahEsActivityNoticeKind {
  switch (eventType) {
    case 'PatientCreated':
      return 'patient_created'
    case 'PatientUpdated':
      return 'patient_updated'
    case 'ActionCreated':
      return 'action_created'
    case 'ActionUpdated':
      return 'action_updated'
    case 'AppPermissionsUpdated':
      return 'permissions'
    default:
      return 'other'
  }
}

function isCreateOutcome(outcome: string): boolean {
  return (CREATE_OUTCOMES as readonly string[]).includes(outcome)
}

function isMatchOutcome(outcome: string): outcome is NoahEsActivityMatchBy {
  return (MATCH_OUTCOMES as readonly string[]).includes(outcome)
}

function failureCode(outcome: string): NoahEsActivityFailure {
  return KNOWN_FAILURES.get(outcome) ?? 'other'
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.getTime()}|${id}`, 'utf8').toString('base64url')
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  let decoded = ''
  try {
    decoded = Buffer.from(cursor, 'base64url').toString('utf8')
  } catch {
    throw new NoahEsActivityCursorError()
  }
  const match = /^(\d+)\|(\d+)$/.exec(decoded)
  if (match == null) throw new NoahEsActivityCursorError()
  const createdAt = new Date(Number(match[1]))
  if (Number.isNaN(createdAt.getTime())) throw new NoahEsActivityCursorError()
  return { createdAt, id: match[2]! }
}

function clampPageSize(pageSize: number | undefined): number {
  if (pageSize == null || !Number.isInteger(pageSize)) return PAGE_CAP
  return Math.min(PAGE_CAP, Math.max(1, pageSize))
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

function asCount(value: unknown): number {
  const n = typeof value === 'bigint' ? Number(value) : Number(value)
  return Number.isFinite(n) ? n : 0
}

function asCountOrNull(value: unknown): number | null {
  if (value == null) return null
  const n = asCount(value)
  return Number.isFinite(n) ? n : null
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date
  }
  return null
}

function parseJson(value: unknown): Record<string, unknown> | null {
  if (value != null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }
  return null
}

async function queryRows<T>(dataSource: DataSource, sql: string, params: unknown[]): Promise<T[]> {
  return (await dataSource.query(sql, params)) as T[]
}
