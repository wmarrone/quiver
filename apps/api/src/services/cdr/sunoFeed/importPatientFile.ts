import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { patientCsvGateShouldOpen } from '../ingestGraph/fileWaits'
import { applyFeedRow } from './applyFeedRow'
import { feedRowPracticeIdEquals, numIdCell, headerIndex } from './csvRow'
import { isFeedProjectError } from './discardedAtCell'
import { FEED_IMPORT_CHUNK_SIZE } from './feedImportConstants'
import { hashSunoPatientFeedRow } from './feedHash'
import {
  cloneFeedPassCounters,
  seedFeedPassCounters,
  toFeedFilePassResult,
  type FeedFilePassResult,
} from './feedImportResult'
import { persistFileProgress } from './persistFileProgress'
import { projectCdrPatientFromSunoFeedRow } from './projectPatientFeed'
import { rawRowObject, streamFeedDataRows } from './streamFeedFile'
import type { FeedCandidate } from './feedCandidates'
import type { SunoSplitGetStore } from '../sunoSplit/sunoSplitPorts'

export async function importPatientFeedFile(opts: {
  dataSource: DataSource
  orgId: number
  ehrSystem: number
  runId: string
  candidate: FeedCandidate
  splitGet: SunoSplitGetStore
  deadlineMs: number
  now?: () => Date
  onHeartbeat: () => Promise<void>
  onApplied: (n: number) => Promise<void>
}): Promise<FeedFilePassResult> {
  const file = opts.candidate.file
  const nowFn = opts.now ?? (() => new Date())
  const got = await opts.splitGet.getObjectStreamByKey(file.splitS3Key, file.sunoPracticeId)
  let counters = seedFeedPassCounters(file)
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
    if (committed.applied > 0) await opts.onApplied(committed.applied)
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
      kind: 'patient',
      resumeAfterRow: file.importCursorRow,
      shouldStop: () => abortUncommitted || nowFn().getTime() >= opts.deadlineMs,
      onRow: async ({ dataRowIndex, headers, fields }) => {
        const index = headerIndex(headers)
        const ehrId = numIdCell(fields, index, 'patient_id')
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
        const incoming = projectCdrPatientFromSunoFeedRow(headers, fields)
        if (isFeedProjectError(incoming)) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        try {
          incoming.ehrId = ehrId
          const hash = hashSunoPatientFeedRow(headers, fields)
          const result = await applyFeedRow({
            manager: qr.manager,
            entity: CdrPatient,
            dual: 'patient',
            captureKind: 'patient_feed',
            orgId: opts.orgId,
            ehrSystem: opts.ehrSystem,
            runId: opts.runId,
            ehrId,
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
            `[suno-feed] patient row error file=${file.slug} row=${dataRowIndex} ehrId=${ehrId}`,
            err instanceof Error ? err.message : 'error',
          )
          abortUncommitted = true
          counters = cloneFeedPassCounters(committed)
          if (qr.isTransactionActive) {
            await qr.rollbackTransaction()
          }
          inChunk = 0
          await persistCommitted()
          return 'error'
        }
      },
    })

    if (inChunk > 0 && qr.isTransactionActive) {
      await qr.commitTransaction()
      committed = cloneFeedPassCounters(counters)
    } else if (qr.isTransactionActive) {
      await qr.rollbackTransaction()
    }

    if (streamed.headerError != null) {
      console.error(`[suno-feed] patient header error file=${file.slug}`)
      return toFeedFilePassResult(counters, {
        reachedEof: false,
        headerError: streamed.headerError,
      })
    }

    if (!streamed.reachedEof && !abortUncommitted) {
      committed = cloneFeedPassCounters(counters)
      await persistCommitted()
    } else if (streamed.reachedEof && counters.applied > 0) {
      await opts.onApplied(counters.applied)
    }

    return toFeedFilePassResult(abortUncommitted ? committed : counters, {
      reachedEof: streamed.reachedEof && !abortUncommitted,
      headerError: streamed.headerError,
    })
  } finally {
    await qr.release()
  }
}

export async function setPatientCsvGateIfNeeded(
  dataSource: DataSource,
  connectionId: number,
  patientCsvImportedAt: Date | null | undefined,
  appliedCount: number,
): Promise<void> {
  if (patientCsvImportedAt != null) return
  if (!patientCsvGateShouldOpen(appliedCount)) return
  await dataSource.getRepository(OrgEhrConnection).update(connectionId, {
    patientCsvImportedAt: new Date(),
  })
}
