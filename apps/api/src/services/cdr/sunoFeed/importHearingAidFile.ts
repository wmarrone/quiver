import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { applyHearingAidFeedRow, resolveInvoiceIdForOrg, resolveLineItemIdForOrg } from './applyHearingAidFeedRow'
import { feedRowPracticeIdEquals, headerIndex, numIdCell } from './csvRow'
import { FEED_IMPORT_CHUNK_SIZE } from './feedImportConstants'
import { hashSunoHearingAidFeedRow } from './feedHash'
import {
  cloneFeedPassCounters,
  seedFeedPassCounters,
  toFeedFilePassResult,
  type FeedFilePassResult,
} from './feedImportResult'
import { persistFileProgress } from './persistFileProgress'
import {
  isHearingAidProjectError,
  projectHearingAidFeedRow,
} from './projectHearingAidFeed'
import { rawRowObject, streamFeedDataRows } from './streamFeedFile'
import type { FeedCandidate } from './feedCandidates'
import type { SunoSplitGetStore } from '../sunoSplit/sunoSplitPorts'

export async function importHearingAidFeedFile(opts: {
  dataSource: DataSource
  orgId: number
  ehrSystem: number
  runId: string
  candidate: FeedCandidate
  splitGet: SunoSplitGetStore
  deadlineMs: number
  now?: () => Date
  onHeartbeat: () => Promise<void>
}): Promise<FeedFilePassResult> {
  const file = opts.candidate.file
  const nowFn = opts.now ?? (() => new Date())
  const got = await opts.splitGet.getObjectStreamByKey(file.splitS3Key, file.sunoPracticeId)
  const counters = seedFeedPassCounters(file)
  let committed = cloneFeedPassCounters(counters)
  const qr = opts.dataSource.createQueryRunner()
  await qr.connect()
  await qr.startTransaction()
  let inChunk = 0
  let abortUncommitted = false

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
    await qr.commitTransaction()
    committed = cloneFeedPassCounters(counters)
    await persistCommitted()
    await qr.startTransaction()
    inChunk = 0
  }

  try {
    const streamed = await streamFeedDataRows({
      body: got.body,
      kind: 'hearing_aid',
      resumeAfterRow: file.importCursorRow,
      shouldStop: () => abortUncommitted || nowFn().getTime() >= opts.deadlineMs,
      onRow: async ({ dataRowIndex, headers, fields }) => {
        const index = headerIndex(headers)
        const ehrId = numIdCell(fields, index, 'Product Id')
        const patientEhrId = numIdCell(fields, index, 'Patient Id')
        counters.lastProcessedRow = dataRowIndex
        if (!feedRowPracticeIdEquals(fields, index, file.sunoPracticeId)) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        if (ehrId == null) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        if (patientEhrId == null) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        const incoming = projectHearingAidFeedRow(headers, fields)
        if (isHearingAidProjectError(incoming)) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        try {
          const patient = await qr.manager.getRepository(CdrPatient).findOne({
            where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: incoming.patientEhrId },
          })
          if (patient == null) {
            counters.deferred += 1
            inChunk += 1
            if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
            return 'deferred'
          }
          let invoiceId: string | null = null
          if (incoming.saleEhrId != null) {
            invoiceId = await resolveInvoiceIdForOrg(
              qr.manager,
              opts.orgId,
              opts.ehrSystem,
              incoming.saleEhrId,
            )
            if (invoiceId == null) {
              counters.deferred += 1
              inChunk += 1
              if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
              return 'deferred'
            }
          }
          let lineItemId: string | null = null
          if (incoming.saleItemEhrId != null) {
            lineItemId = await resolveLineItemIdForOrg(
              qr.manager,
              opts.orgId,
              opts.ehrSystem,
              incoming.saleItemEhrId,
            )
            if (lineItemId == null) {
              counters.deferred += 1
              inChunk += 1
              if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
              return 'deferred'
            }
          }
          const hash = hashSunoHearingAidFeedRow(headers, fields)
          const result = await applyHearingAidFeedRow({
            manager: qr.manager,
            orgId: opts.orgId,
            ehrSystem: opts.ehrSystem,
            runId: opts.runId,
            patientId: patient.id,
            invoiceId,
            lineItemId,
            hash,
            rawPayload: rawRowObject(headers, fields),
            incoming,
          })
          if (result.applied) counters.applied += 1
          else counters.skipped += 1
          inChunk += 1
          if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
          return result.applied ? 'applied' : 'skipped'
        } catch (err) {
          console.error(
            `[suno-feed] hearing_aid row error file=${file.slug} row=${dataRowIndex} ehrId=${ehrId}`,
            err instanceof Error ? err.message : 'error',
          )
          abortUncommitted = true
          return 'error'
        }
      },
    })
    if (abortUncommitted) {
      await qr.rollbackTransaction()
      await persistCommitted()
      return toFeedFilePassResult(committed, { reachedEof: false, headerError: streamed.headerError })
    }
    await flushChunk()
    return toFeedFilePassResult(counters, {
      reachedEof: streamed.reachedEof,
      headerError: streamed.headerError,
    })
  } finally {
    if (qr.isTransactionActive) await qr.rollbackTransaction()
    await qr.release()
  }
}
