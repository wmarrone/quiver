import {
  In,
  IsNull,
  type DataSource,
  type EntityManager,
  type QueryDeepPartialEntity,
} from 'typeorm'
import {
  generateSlug,
  isMarketingSupportListColumnKey,
  listFilename,
  type MarketingSupportListColumnKey,
} from '@quiver/types'
import { AuditLog } from '../../entities/AuditLog'
import { MarketingSupportList } from '../../entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '../../entities/MarketingSupportListDelivery'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListGuestDownload } from '../../entities/MarketingSupportListGuestDownload'
import { MarketingSupportListGuestDownloadRun } from '../../entities/MarketingSupportListGuestDownloadRun'
import { MarketingSupportListMembership } from '../../entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '../../entities/MarketingSupportListRun'
import { buildCsv } from './columnValues.js'
import { loadCandidateGraphsForPatientIds } from './loadCandidateGraphs.js'
import {
  assertMarketingGrantRetrievable,
  MarketingGuestSessionError,
  MarketingHandoffError,
  maskMarketingEmail,
  triggerFor,
} from './marketingHandoff.js'
import { orderGuestRunsByNewest } from './marketingGuestRunOrder.js'

export type GuestDownloadMode = 'full' | 'runs'

export type GuestDownloadSelection = {
  mode: GuestDownloadMode
  runSlugs: string[]
  earlierItems: boolean
}

export type GuestDownloadAuditFacts = {
  orgId: number
  grantId: number
  grantSlug: string
  maskedEmail: string | null
  mode: GuestDownloadMode
  runSlugs: string[]
  includesEarlierItems: boolean
  rowCount: number
}

export type GuestDownloadRequest = {
  sessionGrantSlug?: string
  selection?: GuestDownloadSelection
  buildAuditRow?: (facts: GuestDownloadAuditFacts) => QueryDeepPartialEntity<AuditLog>
}

export type GuestCsvFile = {
  csv: string
  filename: string
  orgId: number
  grantId: number
  grantSlug: string
  maskedEmail: string | null
  rowCount: number
}

type BuiltExport = {
  csv: string
  filename: string
  rowCount: number
  includedIds: Set<number>
  included: MarketingSupportListMembership[]
}

type RecordedDownload = {
  mode: GuestDownloadMode
  runSlugs: string[]
  includesEarlierItems: boolean
}

export async function downloadMarketingGuestCsv(
  dataSource: DataSource,
  grantId: number,
  now: Date,
  request: GuestDownloadRequest = {},
): Promise<GuestCsvFile> {
  const grant = await dataSource.getRepository(MarketingSupportListDownloadGrant).findOne({
    where: { id: grantId },
  })
  if (grant == null) throw new MarketingHandoffError('not_found')
  await assertMarketingGrantRetrievable(dataSource, grant)
  const list = await dataSource.getRepository(MarketingSupportList).findOne({
    where: { id: grant.listId, orgId: grant.orgId, deactivatedAt: IsNull() },
  })
  if (list == null || list.status === 'paused') throw new MarketingHandoffError('paused')
  return dataSource.transaction((manager) =>
    writeGuestCsv(dataSource, manager, grant.id, now, request),
  )
}

async function writeGuestCsv(
  dataSource: DataSource,
  manager: EntityManager,
  grantId: number,
  now: Date,
  request: GuestDownloadRequest,
): Promise<GuestCsvFile> {
  const locked = await lockRetrievableGrant(dataSource, manager, grantId)
  assertSessionGrantSlug(locked.grant.slug, request.sessionGrantSlug)
  const snapshot = await loadSnapshotMembers(manager, locked.grant)
  const selected = await resolveSelectedRuns(manager, locked.grant, snapshot, request.selection)
  const live = filterLiveMembers(snapshot, request.selection, selected)
  const exported = await buildExport(dataSource, locked.grant, locked.listName, live, now)
  await activateExportedMembers(manager, live, exported.includedIds, now)
  await stampFirstDownload(manager, locked.grant, now)
  await insertDeliveryRow(manager, locked.grant, exported.rowCount)
  const recorded = await insertDownloadHistory(
    manager,
    locked.grant,
    request.selection,
    selected,
    exported,
    now,
  )
  await insertDownloadAudit(
    manager,
    request.buildAuditRow,
    locked.grant,
    recorded,
    exported.rowCount,
  )
  return fileResult(locked.grant, exported)
}

async function lockRetrievableGrant(
  dataSource: DataSource,
  manager: EntityManager,
  grantId: number,
): Promise<{ grant: MarketingSupportListDownloadGrant; listName: string }> {
  const grant = await manager.findOne(MarketingSupportListDownloadGrant, {
    where: { id: grantId },
    lock: { mode: 'pessimistic_write' },
  })
  if (grant == null) throw new MarketingHandoffError('not_found')
  await assertMarketingGrantRetrievable(dataSource, grant)
  const list = await manager.findOne(MarketingSupportList, {
    where: { id: grant.listId, orgId: grant.orgId, deactivatedAt: IsNull() },
  })
  if (list == null || list.status === 'paused') throw new MarketingHandoffError('paused')
  return { grant, listName: list.name }
}

function assertSessionGrantSlug(lockedSlug: string, sessionSlug: string | undefined): void {
  if (sessionSlug == null) return
  if (lockedSlug !== sessionSlug) throw new MarketingGuestSessionError()
}

async function loadSnapshotMembers(
  manager: EntityManager,
  grant: MarketingSupportListDownloadGrant,
): Promise<MarketingSupportListMembership[]> {
  const rows = await manager.find(MarketingSupportListMembership, {
    where: { orgId: grant.orgId, listId: grant.listId },
  })
  const wanted = new Set(grant.memberSlugsJson)
  return rows.filter((row) => wanted.has(row.slug) && row.orgId === grant.orgId)
}

async function resolveSelectedRuns(
  manager: EntityManager,
  grant: MarketingSupportListDownloadGrant,
  snapshot: MarketingSupportListMembership[],
  selection: GuestDownloadSelection | undefined,
): Promise<MarketingSupportListRun[]> {
  if (selection == null || selection.mode === 'full' || selection.runSlugs.length === 0) return []
  const runs = await manager.find(MarketingSupportListRun, {
    where: { orgId: grant.orgId, listId: grant.listId, slug: In(selection.runSlugs) },
  })
  const bySlug = new Map(runs.map((run) => [run.slug, run]))
  const validIds = snapshotRunIds(snapshot)
  const chosen: MarketingSupportListRun[] = []
  for (const slug of selection.runSlugs) {
    const run = bySlug.get(slug)
    if (run == null || !validIds.has(run.id)) throw new MarketingHandoffError('invalid_selection')
    chosen.push(run)
  }
  return chosen
}

function snapshotRunIds(snapshot: MarketingSupportListMembership[]): Set<number> {
  const ids = new Set<number>()
  for (const row of snapshot) {
    if (row.firstAddedRunId != null) ids.add(row.firstAddedRunId)
  }
  return ids
}

function filterLiveMembers(
  snapshot: MarketingSupportListMembership[],
  selection: GuestDownloadSelection | undefined,
  selected: MarketingSupportListRun[],
): MarketingSupportListMembership[] {
  const live = snapshot.filter((row) => row.deactivatedAt == null)
  if (selection == null || selection.mode === 'full') return live
  const ids = new Set(selected.map((run) => run.id))
  return live.filter(
    (row) =>
      (row.firstAddedRunId != null && ids.has(row.firstAddedRunId)) ||
      (selection.earlierItems && row.firstAddedRunId == null),
  )
}

async function buildExport(
  dataSource: DataSource,
  grant: MarketingSupportListDownloadGrant,
  listName: string,
  live: MarketingSupportListMembership[],
  now: Date,
): Promise<BuiltExport> {
  const graphs = await loadCandidateGraphsForPatientIds(
    dataSource,
    grant.orgId,
    grant.listId,
    live.map((row) => row.patientId),
  )
  const byPatient = new Map(graphs.map((graph) => [graph.patient.id, graph]))
  const columnKeys = grant.columnKeysJson.filter((key): key is MarketingSupportListColumnKey =>
    isMarketingSupportListColumnKey(key),
  )
  return rowsToExport(listName, live, byPatient, columnKeys, now)
}

function rowsToExport(
  listName: string,
  live: MarketingSupportListMembership[],
  byPatient: Map<number, Parameters<typeof buildCsv>[1][number]['graph']>,
  columnKeys: MarketingSupportListColumnKey[],
  now: Date,
): BuiltExport {
  const csvRows: Parameters<typeof buildCsv>[1] = []
  const includedIds = new Set<number>()
  const included: MarketingSupportListMembership[] = []
  for (const member of live) {
    const graph = byPatient.get(member.patientId)
    if (graph == null) continue
    csvRows.push({ graph, trigger: triggerFor(member) })
    includedIds.add(member.id)
    included.push(member)
  }
  return {
    csv: buildCsv(columnKeys, csvRows),
    filename: listFilename(listName, now),
    rowCount: csvRows.length,
    includedIds,
    included,
  }
}

async function activateExportedMembers(
  manager: EntityManager,
  live: MarketingSupportListMembership[],
  includedIds: Set<number>,
  now: Date,
): Promise<void> {
  for (const member of live) {
    if (!includedIds.has(member.id) || member.activatedAt != null) continue
    member.activatedAt = now
    member.activationChannel = 'otp'
    await manager.save(member)
  }
}

async function stampFirstDownload(
  manager: EntityManager,
  grant: MarketingSupportListDownloadGrant,
  now: Date,
): Promise<void> {
  if (grant.downloadedAt != null) return
  grant.downloadedAt = now
  await manager.save(grant)
}

async function insertDeliveryRow(
  manager: EntityManager,
  grant: MarketingSupportListDownloadGrant,
  rowCount: number,
): Promise<void> {
  await manager.save(
    manager.create(MarketingSupportListDelivery, {
      slug: generateSlug(),
      orgId: grant.orgId,
      listId: grant.listId,
      kind: 'otp',
      status: 'completed',
      rowCount,
      errorCode: null,
    }),
  )
}

async function insertDownloadHistory(
  manager: EntityManager,
  grant: MarketingSupportListDownloadGrant,
  selection: GuestDownloadSelection | undefined,
  selected: MarketingSupportListRun[],
  exported: BuiltExport,
  now: Date,
): Promise<RecordedDownload> {
  const recorded = await recordedDownload(manager, selection, selected, exported.included)
  const saved = await manager.save(
    manager.create(MarketingSupportListGuestDownload, {
      orgId: grant.orgId,
      listId: grant.listId,
      grantId: grant.id,
      downloadedAt: now,
      mode: recorded.mode,
      includesEarlierItems: recorded.includesEarlierItems,
      rowCount: exported.rowCount,
    }),
  )
  for (const runId of recorded.runIds) {
    await manager.save(
      manager.create(MarketingSupportListGuestDownloadRun, {
        downloadId: saved.id,
        runId,
      }),
    )
  }
  return recorded
}

async function recordedDownload(
  manager: EntityManager,
  selection: GuestDownloadSelection | undefined,
  selected: MarketingSupportListRun[],
  included: MarketingSupportListMembership[],
): Promise<RecordedDownload & { runIds: number[] }> {
  if (selection == null || selection.mode === 'full') {
    return fullModeRecord(manager, included)
  }
  const ordered = orderGuestRunsByNewest(selected)
  return {
    mode: 'runs',
    includesEarlierItems: selection.earlierItems,
    runSlugs: ordered.map((run) => run.slug),
    runIds: ordered.map((run) => run.id),
  }
}

async function fullModeRecord(
  manager: EntityManager,
  included: MarketingSupportListMembership[],
): Promise<RecordedDownload & { runIds: number[] }> {
  const ids = new Set<number>()
  let includesEarlierItems = false
  for (const member of included) {
    if (member.firstAddedRunId == null) includesEarlierItems = true
    else ids.add(member.firstAddedRunId)
  }
  const runs =
    ids.size === 0
      ? []
      : await manager.find(MarketingSupportListRun, { where: { id: In([...ids]) } })
  const ordered = orderGuestRunsByNewest(runs)
  return {
    mode: 'full',
    includesEarlierItems,
    runSlugs: ordered.map((run) => run.slug),
    runIds: ordered.map((run) => run.id),
  }
}

async function insertDownloadAudit(
  manager: EntityManager,
  buildAuditRow: GuestDownloadRequest['buildAuditRow'],
  grant: MarketingSupportListDownloadGrant,
  recorded: RecordedDownload,
  rowCount: number,
): Promise<void> {
  if (buildAuditRow == null) return
  const row = buildAuditRow({
    orgId: grant.orgId,
    grantId: grant.id,
    grantSlug: grant.slug,
    maskedEmail: grant.recipientEmail != null ? maskMarketingEmail(grant.recipientEmail) : null,
    mode: recorded.mode,
    runSlugs: recorded.runSlugs,
    includesEarlierItems: recorded.includesEarlierItems,
    rowCount,
  })
  await manager.insert(AuditLog, row)
}

function fileResult(grant: MarketingSupportListDownloadGrant, exported: BuiltExport): GuestCsvFile {
  return {
    csv: exported.csv,
    filename: exported.filename,
    orgId: grant.orgId,
    grantId: grant.id,
    grantSlug: grant.slug,
    maskedEmail: grant.recipientEmail != null ? maskMarketingEmail(grant.recipientEmail) : null,
    rowCount: exported.rowCount,
  }
}
