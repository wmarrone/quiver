import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrVisit } from '../../../entities/CdrVisit'
import {
  buildMetadataReferenceCache,
  resolveAppointmentTypeName,
  resolveClinicId,
} from '../../../cdr/adapters/suno/sunoMetadataReferenceResolve'
import { applyFeedRow } from './applyFeedRow'
import { cellAt, feedRowPracticeIdEquals, headerIndex, numIdCell } from './csvRow'
import { isFeedProjectError } from './discardedAtCell'
import { FEED_IMPORT_CHUNK_SIZE } from './feedImportConstants'
import { hashSunoVisitFeedRow } from './feedHash'
import {
  cloneFeedPassCounters,
  seedFeedPassCounters,
  toFeedFilePassResult,
  type FeedFilePassResult,
} from './feedImportResult'
import { persistFileProgress } from './persistFileProgress'
import { visitAnchorDateForRow } from '../visitAnchorDate'
import { projectCdrVisitFromSunoFeedRow } from './projectVisitFeed'
import { rawRowObject, streamFeedDataRows } from './streamFeedFile'
import type { FeedCandidate } from './feedCandidates'
import type { SunoSplitGetStore } from '../sunoSplit/sunoSplitPorts'

export async function importAppointmentFeedFile(opts: {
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
      kind: 'appointment',
      resumeAfterRow: file.importCursorRow,
      shouldStop: () => abortUncommitted || nowFn().getTime() >= opts.deadlineMs,
      onRow: async ({ dataRowIndex, headers, fields }) => {
        const index = headerIndex(headers)
        const ehrId = numIdCell(fields, index, 'appointment_id')
        const patientEhrId = numIdCell(fields, index, 'patient_id')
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
          counters.unattached += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'unattached'
        }
        const incoming = projectCdrVisitFromSunoFeedRow(headers, fields)
        if (isFeedProjectError(incoming)) {
          counters.rowErrors += 1
          if (inChunk === 0) committed = cloneFeedPassCounters(counters)
          return 'error'
        }
        try {
          incoming.ehrId = ehrId
          const result = await (async () => {
            const patient = await qr.manager.getRepository(CdrPatient).findOne({
              where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId: patientEhrId },
            })
            if (patient == null) {
              return { applied: false, deferred: true as const }
            }
            incoming.patientId = patient.id
            const locationId = resolveClinicId(
              cache,
              cellAt(fields, index, 'clinic_id'),
              cellAt(fields, index, 'clinic_name'),
            )
            if (locationId != null) incoming.locationId = locationId
            const appointmentTypeId = resolveAppointmentTypeName(
              cache,
              cellAt(fields, index, 'appointment_type'),
            )
            if (appointmentTypeId != null) incoming.appointmentTypeId = appointmentTypeId
            const hash = hashSunoVisitFeedRow(headers, fields)
            const appliedRow = await applyFeedRow({
              manager: qr.manager,
              entity: CdrVisit,
              dual: 'visit',
              captureKind: 'visit_feed',
              orgId: opts.orgId,
              ehrSystem: opts.ehrSystem,
              runId: opts.runId,
              ehrId,
              hash,
              rawPayload: rawRowObject(headers, fields),
              incoming,
              derive: (row) => ({
                visitAnchorDate: visitAnchorDateForRow(
                  row,
                  row.locationId == null
                    ? null
                    : (cache.locationTimeZoneById.get(row.locationId) ?? null),
                ),
              }),
            })
            return { applied: appliedRow.applied, deferred: false as const }
          })()
          if (result.deferred) {
            counters.deferred += 1
            inChunk += 1
            if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
            return 'deferred'
          }
          if (result.applied) counters.applied += 1
          else counters.skipped += 1
          inChunk += 1
          if (inChunk >= FEED_IMPORT_CHUNK_SIZE) await flushChunk()
          return result.applied ? 'applied' : 'skipped'
        } catch (err) {
          console.error(
            `[suno-feed] visit row error file=${file.slug} row=${dataRowIndex} ehrId=${ehrId}`,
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
      console.error(`[suno-feed] visit header error file=${file.slug}`)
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
