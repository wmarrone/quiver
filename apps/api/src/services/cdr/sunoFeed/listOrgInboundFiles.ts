import type { DataSource } from 'typeorm'
import {
  inboundListSince,
  nightKeyFromDeliveryId,
  orgEhrInboundFilesResponseSchema,
  requireSunoEhrSystem,
  SUNO_FEED_KINDS,
  SUNO_ORG_INBOUND_FILE_LIST_CAP,
  type OrgEhrInboundFileRow,
  type OrgEhrInboundFilesResponse,
  type OrgEhrPipelineFileWait,
  type SunoFeedKind,
} from '@quiver/types'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { shouldSkipSaleItemHarvest } from '../billingRemapGate'
import { canConsumeWindow, parentFileWait } from '../ingestGraph'
import { parentKindFor } from './feedParentKind'
import { importStatusToSynthetic } from './importStatusMap'
import type { PipelineWaitContext } from './latestInboundFiles'

const SUNO_CODE = requireSunoEhrSystem().code
const FEED_KIND_SET = new Set<string>(SUNO_FEED_KINDS)
const KIND_ORDER = new Map(SUNO_FEED_KINDS.map((kind, i) => [kind, i]))

export type HistoryFileRow = {
  file: CdrInboundFile
  nightKey: string | null
}

function isHarvestParentCandidate(row: HistoryFileRow): boolean {
  return row.file.status === 'ok' && row.file.drop?.status === 'ok'
}

function olderWindowPendingWait(
  file: CdrInboundFile,
  nightKey: string | null,
  latestByNightKind: ReadonlyMap<string, HistoryFileRow>,
): OrgEhrPipelineFileWait | null {
  if (nightKey == null) return null
  const windows = [...latestByNightKind.values()]
    .filter((row) => row.file.kind === file.kind && row.nightKey != null)
    .map((row) => ({
      kind: row.file.kind,
      windowFrom: new Date(`${row.nightKey}T00:00:00.000Z`),
      status: importStatusToSynthetic(row.file.importStatus),
    }))
  return canConsumeWindow(windows, {
    kind: file.kind,
    windowFrom: new Date(`${nightKey}T00:00:00.000Z`),
  })
    ? null
    : 'older_window_pending'
}

export function pipelineWaitForHistoryFile(
  file: CdrInboundFile,
  nightKey: string | null,
  latestByNightKind: ReadonlyMap<string, HistoryFileRow>,
  ctx: PipelineWaitContext,
): OrgEhrPipelineFileWait | null {
  if (file.importStatus === 'consumed' || file.importStatus === 'gap') return null
  const dropStatus = file.drop?.status
  if (dropStatus != null && dropStatus !== 'ok') return 'drop_not_ok'
  if (file.kind === 'hearing_aid') {
    if (ctx.patientCsvImportedAt == null) return 'patient_gate_closed'
    if (
      shouldSkipSaleItemHarvest({
        billingIdsRemappedAt: ctx.billingIdsRemappedAt,
        hasBillingFacts: ctx.hasBillingFacts === true,
      })
    ) {
      return 'billing_remap_pending'
    }
    return olderWindowPendingWait(file, nightKey, latestByNightKind)
  }
  const parentKind = parentKindFor(file.kind)
  if (parentKind != null && nightKey != null) {
    const parent = latestByNightKind.get(nightKindKey(nightKey, parentKind))
    if (parent != null) {
      const parentStatus = importStatusToSynthetic(parent.file.importStatus)
      if (parentFileWait(parentStatus) === 'wait') return 'parent_not_consumed'
    }
  }
  return olderWindowPendingWait(file, nightKey, latestByNightKind)
}

function nightKindKey(nightKey: string, kind: string): string {
  return `${nightKey}\0${kind}`
}

function receivedAtMs(file: CdrInboundFile): number {
  const received = file.drop?.receivedAt
  return received != null ? received.getTime() : 0
}

/**
 * Latest same-night+kind **import candidate** (file+drop `ok`, receivedAt then id).
 * Harvest `parentKindStatus` only considers those rows; failed-drop children must
 * not become a parent wait.
 */
export function indexLatestByNightKind(rows: readonly HistoryFileRow[]): Map<string, HistoryFileRow> {
  const latest = new Map<string, HistoryFileRow>()
  for (const row of rows) {
    if (row.nightKey == null || !isHarvestParentCandidate(row)) continue
    const key = nightKindKey(row.nightKey, row.file.kind)
    const existing = latest.get(key)
    if (existing == null) {
      latest.set(key, row)
      continue
    }
    const newer =
      receivedAtMs(row.file) > receivedAtMs(existing.file) ||
      (receivedAtMs(row.file) === receivedAtMs(existing.file) && row.file.id > existing.file.id)
    if (newer) latest.set(key, row)
  }
  return latest
}

export function toInboundFileRow(
  row: HistoryFileRow,
  latestByNightKind: ReadonlyMap<string, HistoryFileRow>,
  ctx: PipelineWaitContext,
): OrgEhrInboundFileRow {
  const { file, nightKey } = row
  return {
    slug: file.slug,
    kind: file.kind as SunoFeedKind,
    status: file.status,
    dropStatus: file.drop?.status ?? null,
    dropFailureReason: file.drop?.failureReason ?? null,
    importStatus: file.importStatus,
    rowCount: file.rowCount,
    appliedRowCount: file.appliedRowCount,
    deferredRowCount: file.deferredRowCount,
    rowErrorCount: file.rowErrorCount,
    unattachedRowCount: file.unattachedRowCount ?? null,
    importCursorRow: file.importCursorRow,
    minSourceUpdatedAt: file.minSourceUpdatedAt?.toISOString() ?? null,
    maxSourceUpdatedAt: file.maxSourceUpdatedAt?.toISOString() ?? null,
    importedAt: file.importedAt?.toISOString() ?? null,
    receivedAt: file.drop?.receivedAt?.toISOString() ?? file.createdAt.toISOString(),
    deliveryId: file.drop?.deliveryId ?? null,
    nightKey,
    wait: pipelineWaitForHistoryFile(file, nightKey, latestByNightKind, ctx),
  }
}

function compareInboundRows(a: OrgEhrInboundFileRow, b: OrgEhrInboundFileRow): number {
  const nightCmp = (b.nightKey ?? '').localeCompare(a.nightKey ?? '')
  if (nightCmp !== 0) return nightCmp
  const kindCmp = (KIND_ORDER.get(a.kind) ?? 99) - (KIND_ORDER.get(b.kind) ?? 99)
  if (kindCmp !== 0) return kindCmp
  const receivedCmp = b.receivedAt.localeCompare(a.receivedAt)
  if (receivedCmp !== 0) return receivedCmp
  return a.slug.localeCompare(b.slug)
}

export function assembleInboundFilesResponse(opts: {
  openRows: readonly HistoryFileRow[]
  consumedRows: readonly HistoryFileRow[]
  consumedListedCount: number
  ctx: PipelineWaitContext
  cap?: number
}): OrgEhrInboundFilesResponse {
  const cap = opts.cap ?? SUNO_ORG_INBOUND_FILE_LIST_CAP
  const waitIndex = indexLatestByNightKind([...opts.openRows, ...opts.consumedRows])
  const files = [...opts.openRows, ...opts.consumedRows]
    .filter((row) => FEED_KIND_SET.has(row.file.kind) && row.file.status === 'ok')
    .map((row) => toInboundFileRow(row, waitIndex, opts.ctx))
    .sort(compareInboundRows)
  return {
    files,
    truncated: opts.consumedListedCount > cap,
    listedCount: opts.consumedListedCount,
  }
}

function toHistoryRows(files: CdrInboundFile[]): HistoryFileRow[] {
  return files.map((file) => ({
    file,
    nightKey: file.drop?.deliveryId != null ? nightKeyFromDeliveryId(file.drop.deliveryId) : null,
  }))
}

function practiceFileBase(dataSource: DataSource, sunoPracticeId: string, since: Date) {
  return dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where('f.suno_practice_id = :practiceId', { practiceId: sunoPracticeId })
    .andWhere('f.kind IN (:...kinds)', { kinds: [...SUNO_FEED_KINDS] })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.receivedAt >= :since', { since })
}

export async function loadOrgInboundFiles(
  dataSource: DataSource,
  org: { ehrPracticeId: string | null; ehrSystem: number | null } | undefined,
  ctx: PipelineWaitContext = {},
  now: Date = new Date(),
): Promise<OrgEhrInboundFilesResponse> {
  if (org == null || org.ehrPracticeId == null || org.ehrSystem !== SUNO_CODE) {
    return { files: [], truncated: false, listedCount: 0 }
  }
  const since = inboundListSince(now)
  const cap = SUNO_ORG_INBOUND_FILE_LIST_CAP
  try {
    const openFiles = await practiceFileBase(dataSource, org.ehrPracticeId, since)
      .andWhere('(f.import_status IS NULL OR f.import_status IN (:...open))', {
        open: ['importing', 'gap'],
      })
      .getMany()
    const consumedListedCount = await practiceFileBase(dataSource, org.ehrPracticeId, since)
      .andWhere('f.import_status = :consumed', { consumed: 'consumed' })
      .getCount()
    const consumedFiles = await practiceFileBase(dataSource, org.ehrPracticeId, since)
      .andWhere('f.import_status = :consumed', { consumed: 'consumed' })
      // Property path: TypeORM take()+join looks up orderBy columns and throws
      // `databaseName` of undefined when the SQL column name is used instead.
      .orderBy('d.receivedAt', 'DESC')
      .addOrderBy('f.id', 'DESC')
      .take(cap)
      .getMany()
    return assembleInboundFilesResponse({
      openRows: toHistoryRows(openFiles),
      consumedRows: toHistoryRows(consumedFiles),
      consumedListedCount,
      ctx,
      cap,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'inbound file read failed'
    console.error('[org-ehr-inbound-files] inbound file read failed', message)
    return {
      files: [],
      truncated: false,
      listedCount: 0,
      error: 'Could not load practice files',
    }
  }
}

export function parseInboundFilesResponse(
  response: OrgEhrInboundFilesResponse,
): OrgEhrInboundFilesResponse {
  return orgEhrInboundFilesResponseSchema.parse(response)
}
