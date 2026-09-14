import type { DataSource } from 'typeorm'
import type { SunoBulkFeedKind, SunoCsvOnlyFeedCaptureKind, SunoFeedCaptureKind } from '@quiver/types'
import { CdrAdjustment } from '../../../entities/CdrAdjustment'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPayment } from '../../../entities/CdrPayment'
import { CdrVisit } from '../../../entities/CdrVisit'
import {
  buildMetadataReferenceCache,
  resolveClinicId,
  resolveStaffName,
  type MetadataReferenceCache,
} from '../../../cdr/adapters/suno/sunoMetadataReferenceResolve'
import { applyFeedRow } from './applyFeedRow'
import { applyCsvOnlyFeedRow } from './applyCsvOnlyFeedRow'
import { cellAt, feedRowPracticeIdEquals, headerIndex, numIdCell } from './csvRow'
import { isFeedProjectError } from './discardedAtCell'
import { FEED_IMPORT_CHUNK_SIZE } from './feedImportConstants'
import {
  hashSunoAdjustmentFeedRow,
  hashSunoLineItemFeedRow,
  hashSunoPaymentFeedRow,
  hashSunoRefundFeedRow,
  hashSunoSaleFeedRow,
} from './feedHash'
import {
  cloneFeedPassCounters,
  seedFeedPassCounters,
  toFeedFilePassResult,
  type FeedFilePassResult,
} from './feedImportResult'
import { persistFileProgress } from './persistFileProgress'
import {
  MissingFeedUpdatedAtError,
  projectCdrAdjustmentFromSunoFeedRow,
  projectCdrInvoiceFromSunoSaleFeedRow,
  projectCdrLineItemFromSunoFeedRow,
  projectCdrPaymentFromSunoPaymentFeedRow,
  projectCdrPaymentFromSunoRefundFeedRow,
} from './projectBillingFeed'
import { recomputeInvoiceTotals } from './recomputeInvoiceTotals'
import { rawRowObject, streamFeedDataRows } from './streamFeedFile'
import type { FeedCandidate } from './feedCandidates'
import type { SunoSplitGetStore } from '../sunoSplit/sunoSplitPorts'

export type BillingFeedKind = Extract<
  SunoBulkFeedKind,
  'sale' | 'line_item' | 'payment' | 'refund' | 'adjustment'
>

function staffHeaderForKind(kind: BillingFeedKind): string {
  if (kind === 'refund') return 'refunded_by'
  if (kind === 'adjustment') return 'staff'
  return 'provider_full_name'
}

async function resolvePatientId(
  manager: DataSource['manager'],
  orgId: number,
  ehrSystem: number,
  patientEhrId: string,
): Promise<number | null> {
  const row = await manager.getRepository(CdrPatient).findOne({
    where: { orgId, ehrSystem, ehrId: patientEhrId },
  })
  return row?.id ?? null
}

async function resolveInvoiceId(
  manager: DataSource['manager'],
  orgId: number,
  ehrSystem: number,
  saleId: string,
): Promise<string | null> {
  const row = await manager.getRepository(CdrInvoice).findOne({
    where: { orgId, ehrSystem, ehrId: saleId },
  })
  return row?.id ?? null
}

export async function importBillingFeedFile(opts: {
  dataSource: DataSource
  orgId: number
  ehrSystem: number
  runId: string
  candidate: FeedCandidate
  kind: BillingFeedKind
  splitGet: SunoSplitGetStore
  deadlineMs: number
  now?: () => Date
  onHeartbeat: () => Promise<void>
}): Promise<FeedFilePassResult> {
  const file = opts.candidate.file
  const nowFn = opts.now ?? (() => new Date())
  const got = await opts.splitGet.getObjectStreamByKey(file.splitS3Key, file.sunoPracticeId)
  let counters = seedFeedPassCounters(file)
  let committed = cloneFeedPassCounters(counters)
  const cache = await opts.dataSource.transaction(async (manager) =>
    buildMetadataReferenceCache(manager, opts.orgId, opts.ehrSystem),
  )
  const qr = opts.dataSource.createQueryRunner()
  await qr.connect()
  await qr.startTransaction()
  let inChunk = 0
  let abortUncommitted = false
  const touchedInvoices = new Set<string>()

  async function persistCommitted(): Promise<void> {
    await opts.dataSource.transaction(async (manager) => {
      await persistFileProgress(manager, file.id, {
        importStatus: 'importing',
        importCursorRow: committed.lastProcessedRow,
        appliedRowCount: committed.applied,
        deferredRowCount: committed.deferred,
        rowErrorCount: committed.rowErrors,
        unattachedRowCount: committed.unattached,
      })
    })
    await opts.onHeartbeat()
  }

  async function flushChunk(): Promise<void> {
    if (inChunk === 0) return
    if (touchedInvoices.size > 0) {
      await recomputeInvoiceTotals(qr.manager, opts.orgId, touchedInvoices)
      touchedInvoices.clear()
    }
    await qr.commitTransaction()
    committed = cloneFeedPassCounters(counters)
    await persistCommitted()
    await qr.startTransaction()
    inChunk = 0
  }

  try {
    const streamed = await streamFeedDataRows({
      body: got.body,
      kind: opts.kind,
      resumeAfterRow: file.importCursorRow,
      shouldStop: () => abortUncommitted || nowFn().getTime() >= opts.deadlineMs,
      onRow: async ({ dataRowIndex, headers, fields }) => {
        const index = headerIndex(headers)
        counters.lastProcessedRow = dataRowIndex
        if (!feedRowPracticeIdEquals(fields, index, file.sunoPracticeId)) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        try {
          const outcome = await applyBillingRow({
            kind: opts.kind,
            manager: qr.manager,
            orgId: opts.orgId,
            ehrSystem: opts.ehrSystem,
            runId: opts.runId,
            headers,
            fields,
            index,
            cache,
            touchedInvoices,
          })
          if (outcome === 'error') {
            counters.rowErrors += 1
            if (inChunk === 0) committed = cloneFeedPassCounters(counters)
            return 'error'
          }
          if (outcome === 'deferred') {
            counters.deferred += 1
            inChunk += 1
            if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
            return 'deferred'
          }
          if (outcome === 'applied') counters.applied += 1
          else counters.skipped += 1
          inChunk += 1
          if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
          return outcome
        } catch (err) {
          if (err instanceof MissingFeedUpdatedAtError) {
            abortUncommitted = true
            counters = cloneFeedPassCounters(committed)
            if (qr.isTransactionActive) await qr.rollbackTransaction()
            inChunk = 0
            await persistCommitted()
            throw err
          }
          console.error(
            `[suno-feed] ${opts.kind} row error file=${file.slug} row=${dataRowIndex}`,
            err instanceof Error ? err.message : 'error',
          )
          abortUncommitted = true
          counters = cloneFeedPassCounters(committed)
          if (qr.isTransactionActive) await qr.rollbackTransaction()
          inChunk = 0
          await persistCommitted()
          return 'error'
        }
      },
    })

    if (inChunk > 0 && qr.isTransactionActive) {
      if (touchedInvoices.size > 0) {
        await recomputeInvoiceTotals(qr.manager, opts.orgId, touchedInvoices)
      }
      await qr.commitTransaction()
      committed = cloneFeedPassCounters(counters)
    } else if (qr.isTransactionActive) {
      await qr.rollbackTransaction()
    }

    if (streamed.headerError != null) {
      console.error(`[suno-feed] ${opts.kind} header error file=${file.slug}`)
    } else if (!streamed.reachedEof && !abortUncommitted) {
      committed = cloneFeedPassCounters(counters)
      await persistCommitted()
    }

    return toFeedFilePassResult(abortUncommitted ? committed : counters, {
      reachedEof: streamed.reachedEof && !abortUncommitted,
      headerError: streamed.headerError,
    })
  } finally {
    await qr.release()
  }
}

async function applyBillingRow(opts: {
  kind: BillingFeedKind
  manager: DataSource['manager']
  orgId: number
  ehrSystem: number
  runId: string
  headers: readonly string[]
  fields: readonly string[]
  index: Map<string, number>
  cache: MetadataReferenceCache
  touchedInvoices: Set<string>
}): Promise<'applied' | 'deferred' | 'skipped' | 'error'> {
  const patientEhrId = numIdCell(opts.fields, opts.index, 'patient_id')
  if (opts.kind === 'sale') {
    const saleId = numIdCell(opts.fields, opts.index, 'sale_id')
    if (saleId == null) return 'error'
    if (patientEhrId == null) return 'deferred'
    const patientId = await resolvePatientId(opts.manager, opts.orgId, opts.ehrSystem, patientEhrId)
    if (patientId == null) return 'deferred'
    const incoming = projectCdrInvoiceFromSunoSaleFeedRow(opts.headers, opts.fields)
    if (isFeedProjectError(incoming)) return 'error'
    incoming.ehrId = saleId
    incoming.patientId = patientId
    const clinicIdCell = cellAt(opts.fields, opts.index, 'clinic_id')
    const clinicNameCell = cellAt(opts.fields, opts.index, 'clinic_name')
    const locationId = resolveClinicId(opts.cache, clinicIdCell, clinicNameCell)
    if (clinicIdCell.length > 0 || clinicNameCell.length > 0) {
      incoming.locationId = locationId ?? null
    }
    const staffCell = cellAt(opts.fields, opts.index, staffHeaderForKind('sale'))
    const staffId = resolveStaffName(opts.cache, staffCell)
    if (staffCell.length > 0) incoming.staffEhrUserId = staffId ?? null
    const appointmentId = numIdCell(opts.fields, opts.index, 'appointment_id')
    if (appointmentId != null) {
      const visit = await opts.manager.getRepository(CdrVisit).findOne({
        where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: appointmentId },
      })
      incoming.visitId = visit?.id ?? null
    }
    const result = await applyCsvOnlyFeedRow({
      manager: opts.manager,
      entity: CdrInvoice,
      captureKind: 'invoice_feed',
      orgId: opts.orgId,
      ehrSystem: opts.ehrSystem,
      runId: opts.runId,
      ehrId: saleId,
      hash: hashSunoSaleFeedRow(opts.headers, opts.fields),
      rawPayload: rawRowObject(opts.headers, opts.fields),
      incoming,
    })
    opts.touchedInvoices.add(
      (
        await opts.manager.getRepository(CdrInvoice).findOne({
          where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: saleId },
        })
      )?.id ?? '',
    )
    opts.touchedInvoices.delete('')
    return result.applied ? 'applied' : 'skipped'
  }

  const saleId = numIdCell(opts.fields, opts.index, 'sale_id')
  if (saleId == null) return 'error'
  const invoiceId = await resolveInvoiceId(opts.manager, opts.orgId, opts.ehrSystem, saleId)
  if (invoiceId == null) return 'deferred'
  if (patientEhrId == null) return 'deferred'
  const patientId = await resolvePatientId(opts.manager, opts.orgId, opts.ehrSystem, patientEhrId)
  if (patientId == null) return 'deferred'

  const locationId = resolveClinicId(
    opts.cache,
    cellAt(opts.fields, opts.index, 'clinic_id'),
    cellAt(opts.fields, opts.index, 'clinic_name'),
  )
  const staffId = resolveStaffName(opts.cache, cellAt(opts.fields, opts.index, staffHeaderForKind(opts.kind)))
  const lineEhrId = numIdCell(opts.fields, opts.index, 'sale_item_id')
  let lineItemId: string | null = null
  if (lineEhrId != null) {
    const line = await opts.manager.getRepository(CdrLineItem).findOne({
      where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: lineEhrId },
    })
    lineItemId = line?.id ?? null
  }

  if (opts.kind === 'line_item') {
    if (lineEhrId == null) return 'error'
    const incoming = projectCdrLineItemFromSunoFeedRow(opts.headers, opts.fields)
    if (isFeedProjectError(incoming)) return 'error'
    incoming.ehrId = lineEhrId
    incoming.invoiceId = invoiceId
    const result = await applyFeedRow({
      manager: opts.manager,
      entity: CdrLineItem,
      dual: 'line_item',
      captureKind: 'line_item_feed' satisfies SunoFeedCaptureKind,
      orgId: opts.orgId,
      ehrSystem: opts.ehrSystem,
      runId: opts.runId,
      ehrId: lineEhrId,
      hash: hashSunoLineItemFeedRow(opts.headers, opts.fields),
      rawPayload: rawRowObject(opts.headers, opts.fields),
      incoming,
    })
    opts.touchedInvoices.add(invoiceId)
    return result.applied ? 'applied' : 'skipped'
  }

  if (opts.kind === 'payment' || opts.kind === 'refund') {
    const incoming =
      opts.kind === 'payment'
        ? projectCdrPaymentFromSunoPaymentFeedRow(opts.headers, opts.fields)
        : projectCdrPaymentFromSunoRefundFeedRow(opts.headers, opts.fields)
    if (isFeedProjectError(incoming)) return 'error'
    if (incoming.ehrId == null) return 'error'
    incoming.patientId = patientId
    incoming.invoiceId = invoiceId
    if (lineItemId != null) incoming.lineItemId = lineItemId
    if (locationId != null) incoming.locationId = locationId
    if (staffId != null) incoming.staffEhrUserId = staffId
    const captureKind: SunoCsvOnlyFeedCaptureKind =
      opts.kind === 'payment' ? 'payment_feed' : 'refund_feed'
    const result = await applyCsvOnlyFeedRow({
      manager: opts.manager,
      entity: CdrPayment,
      captureKind,
      orgId: opts.orgId,
      ehrSystem: opts.ehrSystem,
      runId: opts.runId,
      ehrId: incoming.ehrId,
      hash:
        opts.kind === 'payment'
          ? hashSunoPaymentFeedRow(opts.headers, opts.fields)
          : hashSunoRefundFeedRow(opts.headers, opts.fields),
      rawPayload: rawRowObject(opts.headers, opts.fields),
      incoming,
    })
    return result.applied ? 'applied' : 'skipped'
  }

  const incoming = projectCdrAdjustmentFromSunoFeedRow(opts.headers, opts.fields)
  if (isFeedProjectError(incoming)) return 'error'
  if (incoming.ehrId == null) return 'error'
  incoming.patientId = patientId
  incoming.invoiceId = invoiceId
  if (lineItemId != null) incoming.lineItemId = lineItemId
  if (locationId != null) incoming.locationId = locationId
  if (staffId != null) incoming.staffEhrUserId = staffId
  const result = await applyCsvOnlyFeedRow({
    manager: opts.manager,
    entity: CdrAdjustment,
    captureKind: 'adjustment_feed',
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    runId: opts.runId,
    ehrId: incoming.ehrId,
    hash: hashSunoAdjustmentFeedRow(opts.headers, opts.fields),
    rawPayload: rawRowObject(opts.headers, opts.fields),
    incoming,
  })
  return result.applied ? 'applied' : 'skipped'
}
