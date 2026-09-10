import type { Readable } from 'node:stream'
import type { DataSource, EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import { archiveInboundS3Key } from '@quiver/types'
import type { CdrInboundDrop } from '../../../entities/CdrInboundDrop'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPayment } from '../../../entities/CdrPayment'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { BILLING_REMAP_CATALOG_KINDS, orgHasBillingFacts } from '../billingRemapGate'
import { isGoneS3Error } from '../sunoSplit/sunoSplitS3'
import type { SunoSplitGetStore } from '../sunoSplit/sunoSplitPorts'
import { cellAt, headerIndex, numIdCell } from './csvRow'
import { FEED_IMPORT_CHUNK_SIZE } from './feedImportConstants'
import { streamFeedDataRows } from './streamFeedFile'
import { isChicagoVcpHour } from './chicagoVcpHour'
import {
  isFeedShapedLineEhrId,
  isSyntheticBillingEhrId,
  namespacedPaymentEhrId,
  namespacedRefundEhrId,
} from '../billingTransactionSignedCents'

export class BillingRemapCatalogGoneError extends Error {
  constructor(splitKey: string, archiveKey: string) {
    super(`suno-feed: 6a catalog gone split=${splitKey} archive=${archiveKey}`)
    this.name = 'BillingRemapCatalogGoneError'
  }
}

export type RemapBillingIdsResult =
  | { status: 'already-stamped' }
  | { status: 'vcp-skip' }
  | { status: 'noop-stamped' }
  | { status: 'waiting-catalog' }
  | { status: 'finished' }
  | { status: 'budget-stop' }

/** Sentinel: this catalog file id is fully done; do not Get it again. */
export const BILLING_REMAP_CURSOR_FILE_DONE = -1

export function shouldSkipRemapCatalogFile(
  fileId: number,
  cursor: { fileId: number | null; row: number | null },
): boolean {
  if (cursor.fileId == null) return false
  if (fileId < cursor.fileId) return true
  return fileId === cursor.fileId && cursor.row === BILLING_REMAP_CURSOR_FILE_DONE
}

export function resumeAfterRowForRemapFile(
  fileId: number,
  cursor: { fileId: number | null; row: number | null },
): number | null {
  if (cursor.fileId === fileId && cursor.row != null && cursor.row >= 0) return cursor.row
  return null
}

function isGoneObjectError(err: unknown): boolean {
  if (isGoneS3Error(err)) return true
  if (err != null && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
    return true
  }
  const msg = err instanceof Error ? err.message : String(err)
  return /ENOENT|no such file/i.test(msg)
}

export function pickTightResidual<T extends { ehrId: string | null }>(
  unmatched: T[],
): T | null {
  if (unmatched.length !== 1) return null
  return unmatched[0] ?? null
}

export function paymentJoinMatches(opts: {
  row: { ehrId: string | null; chargeId: string | null; transactionType: string | null }
  feedId: string
  kind: 'payment' | 'refund'
}): boolean {
  const namespaced =
    opts.kind === 'refund' ? namespacedRefundEhrId(opts.feedId) : namespacedPaymentEhrId(opts.feedId)
  if (opts.row.ehrId === namespaced) return true
  if (opts.row.chargeId != null && String(opts.row.chargeId) === String(opts.feedId)) return true
  if (opts.row.ehrId === String(opts.feedId)) return true
  return false
}

export async function findPaymentForUiReportUpdate<T extends { ehrId?: string | null; legacyEhrId?: string | null }>(
  repo: { findOne: (opts: { where: object }) => Promise<T | null> },
  opts: {
    orgId: number
    ehrSystem: number
    syntheticEhrId: string | null
    chargeId: string | null
    kind: 'payment' | 'refund'
  },
): Promise<T | null> {
  const base = { orgId: opts.orgId, ehrSystem: opts.ehrSystem }
  const keys: Array<Record<string, unknown>> = []
  if (opts.syntheticEhrId != null && opts.syntheticEhrId.length > 0) {
    keys.push({ ...base, ehrId: opts.syntheticEhrId })
    keys.push({ ...base, legacyEhrId: opts.syntheticEhrId })
  }
  if (opts.chargeId != null && opts.chargeId.length > 0) {
    const namespaced =
      opts.kind === 'refund'
        ? namespacedRefundEhrId(opts.chargeId)
        : namespacedPaymentEhrId(opts.chargeId)
    keys.push({ ...base, chargeId: opts.chargeId })
    keys.push({ ...base, ehrId: opts.chargeId })
    keys.push({ ...base, ehrId: namespaced })
    keys.push({ ...base, legacyEhrId: opts.chargeId })
  }
  const seen = new Set<string>()
  for (const where of keys) {
    const sig = JSON.stringify(where)
    if (seen.has(sig)) continue
    seen.add(sig)
    const found = await repo.findOne({ where })
    if (found != null) return found
  }
  return null
}

type RemapOccupant = {
  id: string
  ehrId: string | null
  legacyEhrId: string | null
  deactivatedAt: Date | null
}

async function mergeOntoOccupant<T extends RemapOccupant>(
  repo: { save: (row: T) => Promise<unknown> },
  source: T,
  occupant: T,
): Promise<'merged'> {
  if (occupant.deactivatedAt != null) occupant.deactivatedAt = null
  occupant.legacyEhrId = occupant.legacyEhrId ?? source.ehrId
  source.deactivatedAt = new Date()
  await repo.save(occupant)
  await repo.save(source)
  return 'merged'
}

export async function rewriteOrMergeLine(
  manager: EntityManager,
  opts: { source: CdrLineItem; targetEhrId: string },
): Promise<'rewritten' | 'merged' | 'noop'> {
  if (opts.source.ehrId === opts.targetEhrId) return 'noop'
  const repo = manager.getRepository(CdrLineItem)
  const occupant = await repo.findOne({
    where: {
      orgId: opts.source.orgId,
      ehrSystem: opts.source.ehrSystem ?? undefined,
      ehrId: opts.targetEhrId,
    },
  })
  if (occupant == null) {
    opts.source.legacyEhrId = opts.source.legacyEhrId ?? opts.source.ehrId
    opts.source.ehrId = opts.targetEhrId
    await repo.save(opts.source)
    return 'rewritten'
  }
  if (occupant.id === opts.source.id) return 'noop'
  return mergeOntoOccupant(repo, opts.source, occupant)
}

export async function rewriteOrMergePayment(
  manager: EntityManager,
  opts: { source: CdrPayment; targetEhrId: string },
): Promise<'rewritten' | 'merged' | 'noop'> {
  if (opts.source.ehrId === opts.targetEhrId) return 'noop'
  const repo = manager.getRepository(CdrPayment)
  const occupant = await repo.findOne({
    where: {
      orgId: opts.source.orgId,
      ehrSystem: opts.source.ehrSystem ?? undefined,
      ehrId: opts.targetEhrId,
    },
  })
  if (occupant == null) {
    opts.source.legacyEhrId = opts.source.legacyEhrId ?? opts.source.ehrId
    opts.source.ehrId = opts.targetEhrId
    await repo.save(opts.source)
    return 'rewritten'
  }
  if (occupant.id === opts.source.id) return 'noop'
  return mergeOntoOccupant(repo, opts.source, occupant)
}

async function resolveLineForSaleItem(
  manager: EntityManager,
  opts: { orgId: number; ehrSystem: number; saleId: string; saleItemId: string },
): Promise<CdrLineItem | null> {
  const repo = manager.getRepository(CdrLineItem)
  const byId = await repo.findOne({
    where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: opts.saleItemId },
  })
  if (byId != null) return byId
  const invoice = await manager.getRepository(CdrInvoice).findOne({
    where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: opts.saleId },
  })
  if (invoice == null) return null
  const onInvoice = await repo.find({
    where: { orgId: opts.orgId, invoiceId: invoice.id, deactivatedAt: IsNull() },
  })
  const unmatched = onInvoice.filter(
    (row) =>
      row.ehrId != null &&
      isSyntheticBillingEhrId(row.ehrId) &&
      !isFeedShapedLineEhrId(row.ehrId),
  )
  return pickTightResidual(unmatched)
}

async function resolvePaymentForFeedId(
  manager: EntityManager,
  opts: {
    orgId: number
    ehrSystem: number
    saleId: string
    feedId: string
    kind: 'payment' | 'refund'
  },
): Promise<CdrPayment | null> {
  const repo = manager.getRepository(CdrPayment)
  const namespaced =
    opts.kind === 'refund' ? namespacedRefundEhrId(opts.feedId) : namespacedPaymentEhrId(opts.feedId)
  const byNamespaced = await repo.findOne({
    where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: namespaced },
  })
  if (byNamespaced != null) return byNamespaced
  const invoice = await manager.getRepository(CdrInvoice).findOne({
    where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: opts.saleId },
  })
  if (invoice == null) return null
  const onInvoice = await repo.find({
    where: { orgId: opts.orgId, invoiceId: invoice.id, deactivatedAt: IsNull() },
  })
  const matched = onInvoice.filter((row) =>
    paymentJoinMatches({ row, feedId: opts.feedId, kind: opts.kind }),
  )
  if (matched.length === 1) return matched[0]!
  const unmatchedSynthetics = onInvoice.filter((row) => {
    if (row.ehrId == null || !isSyntheticBillingEhrId(row.ehrId)) return false
    if (opts.kind === 'refund' && row.transactionType !== 'refund') return false
    if (opts.kind === 'payment' && row.transactionType === 'refund') return false
    if (row.ehrId.startsWith('payment:') || row.ehrId.startsWith('refund:')) return false
    return true
  })
  return pickTightResidual(unmatchedSynthetics)
}

async function openCatalogStream(
  splitGet: SunoSplitGetStore,
  file: CdrInboundFile,
  drop: CdrInboundDrop,
): Promise<{ body: Readable; fromArchive: boolean }> {
  try {
    const got = await splitGet.getObjectStreamByKey(file.splitS3Key)
    return { body: got.body, fromArchive: false }
  } catch (err) {
    if (!isGoneObjectError(err)) throw err
  }
  const archiveKey = archiveInboundS3Key({
    sourceKey: drop.sourceKey,
    versionId: drop.sourceVersionId,
  })
  if (splitGet.getArchiveObjectStreamByKey == null) {
    throw new BillingRemapCatalogGoneError(file.splitS3Key, archiveKey)
  }
  try {
    const got = await splitGet.getArchiveObjectStreamByKey(archiveKey)
    return { body: got.body, fromArchive: true }
  } catch (err) {
    if (isGoneObjectError(err)) {
      throw new BillingRemapCatalogGoneError(file.splitS3Key, archiveKey)
    }
    throw err
  }
}

export async function remapBillingIdsForOrg(opts: {
  dataSource: DataSource
  orgId: number
  ehrSystem: number
  sunoPracticeId: string
  connectionId: number
  billingIdsRemappedAt: Date | null
  splitGet: SunoSplitGetStore
  deadlineMs: number
  now?: () => Date
  onHeartbeat: () => Promise<void>
}): Promise<RemapBillingIdsResult> {
  if (opts.billingIdsRemappedAt != null) return { status: 'already-stamped' }
  const nowFn = opts.now ?? (() => new Date())
  if (isChicagoVcpHour(nowFn())) return { status: 'vcp-skip' }

  if (!(await orgHasBillingFacts(opts.dataSource, opts.orgId))) {
    await opts.dataSource.getRepository(OrgEhrConnection).update(opts.connectionId, {
      billingIdsRemappedAt: nowFn(),
    })
    return { status: 'noop-stamped' }
  }

  const files = await opts.dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where('f.suno_practice_id = :practiceId', { practiceId: opts.sunoPracticeId })
    .andWhere('f.kind IN (:...kinds)', { kinds: [...BILLING_REMAP_CATALOG_KINDS] })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.status = :ok')
    .orderBy('f.id', 'ASC')
    .getMany()

  if (files.length === 0) {
    return { status: 'waiting-catalog' }
  }

  const connRepo = opts.dataSource.getRepository(OrgEhrConnection)
  const conn = await connRepo.findOne({ where: { id: opts.connectionId } })
  let cursor = {
    fileId: conn?.billingRemapCursorFileId ?? null,
    row: conn?.billingRemapCursorRow ?? null,
  }

  async function persistCursor(fileId: number, row: number): Promise<void> {
    await connRepo.update(opts.connectionId, {
      billingRemapCursorFileId: fileId,
      billingRemapCursorRow: row,
    })
    cursor = { fileId, row }
  }

  async function stampFinished(): Promise<void> {
    await connRepo.update(opts.connectionId, {
      billingIdsRemappedAt: nowFn(),
      billingRemapCursorFileId: null,
      billingRemapCursorRow: null,
    })
  }

  let inChunk = 0
  const qr = opts.dataSource.createQueryRunner()
  await qr.connect()
  await qr.startTransaction()

  async function flushChunk(): Promise<void> {
    if (inChunk === 0) return
    await qr.commitTransaction()
    await opts.onHeartbeat()
    await qr.startTransaction()
    inChunk = 0
  }

  try {
    for (const file of files) {
      if (nowFn().getTime() >= opts.deadlineMs) {
        await qr.rollbackTransaction()
        return { status: 'budget-stop' }
      }
      const fileId = Number(file.id)
      if (shouldSkipRemapCatalogFile(fileId, cursor)) continue
      const drop = file.drop
      if (drop == null) continue
      const opened = await openCatalogStream(opts.splitGet, file, drop)
      const kind = file.kind as 'line_item' | 'payment' | 'refund'
      let processedSincePersist = 0
      const afterCatalogRow = async (
        persistFileId: number,
        dataRowIndex: number,
        outcome: 'applied' | 'skipped',
      ): Promise<'applied' | 'skipped'> => {
        if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
        processedSincePersist += 1
        if (processedSincePersist >= FEED_IMPORT_CHUNK_SIZE && inChunk === 0) {
          await persistCursor(persistFileId, dataRowIndex)
          processedSincePersist = 0
        }
        return outcome
      }
      const streamed = await streamFeedDataRows({
        body: opened.body,
        kind,
        resumeAfterRow: resumeAfterRowForRemapFile(fileId, cursor),
        shouldStop: () => nowFn().getTime() >= opts.deadlineMs,
        onRow: async ({ dataRowIndex, headers, fields }) => {
          const index = headerIndex(headers)
          let outcome: 'applied' | 'skipped' = 'skipped'
          if (opened.fromArchive) {
            const practice = cellAt(fields, index, 'practice_id')
            if (practice !== opts.sunoPracticeId) {
              return afterCatalogRow(fileId, dataRowIndex, outcome)
            }
          }
          const saleId = numIdCell(fields, index, 'sale_id')
          if (saleId != null && kind === 'line_item') {
            const saleItemId = numIdCell(fields, index, 'sale_item_id')
            if (saleItemId != null) {
              const source = await resolveLineForSaleItem(qr.manager, {
                orgId: opts.orgId,
                ehrSystem: opts.ehrSystem,
                saleId,
                saleItemId,
              })
              if (source != null) {
                await rewriteOrMergeLine(qr.manager, { source, targetEhrId: saleItemId })
                inChunk += 1
                outcome = 'applied'
              }
            }
          } else if (saleId != null && (kind === 'payment' || kind === 'refund')) {
            const feedId =
              kind === 'refund'
                ? numIdCell(fields, index, 'refund_id')
                : numIdCell(fields, index, 'payment_id')
            if (feedId != null) {
              const source = await resolvePaymentForFeedId(qr.manager, {
                orgId: opts.orgId,
                ehrSystem: opts.ehrSystem,
                saleId,
                feedId,
                kind,
              })
              if (source != null && !(kind === 'payment' && source.transactionType === 'refund')) {
                const target =
                  kind === 'refund' ? namespacedRefundEhrId(feedId) : namespacedPaymentEhrId(feedId)
                await rewriteOrMergePayment(qr.manager, { source, targetEhrId: target })
                inChunk += 1
                outcome = 'applied'
              }
            }
          }
          return afterCatalogRow(fileId, dataRowIndex, outcome)
        },
      })
      if (!streamed.reachedEof) {
        await qr.rollbackTransaction()
        return { status: 'budget-stop' }
      }
      await flushChunk()
      await persistCursor(fileId, BILLING_REMAP_CURSOR_FILE_DONE)
    }
    if (qr.isTransactionActive) await qr.commitTransaction()
    await stampFinished()
    return { status: 'finished' }
  } finally {
    if (qr.isTransactionActive) await qr.rollbackTransaction()
    await qr.release()
  }
}
