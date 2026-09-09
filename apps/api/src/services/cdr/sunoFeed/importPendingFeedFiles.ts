import type { DataSource } from 'typeorm'
import { EHR_SYSTEM_BY_KEY, nightKeyFromDeliveryId } from '@quiver/types'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { Org } from '../../../entities/Org'
import type { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import {
  agePendingWindows,
  canConsumeWindow,
  feedImportOrder,
  fileApplyOutcome,
  parentFileWait,
  type SyntheticWindow,
} from '../ingestGraph'
import type { SunoSplitGetStore } from '../sunoSplit/sunoSplitPorts'
import {
  listFeedImportCandidates,
  orgClaimsSunoPractice,
  type FeedCandidate,
} from './feedCandidates'
import { FEED_IMPORT_TICK_BUDGET_MS } from './feedImportConstants'
import { eofImportPersist, feedThreeCountOk } from './feedImportResult'
import { importAppointmentFeedFile } from './importAppointmentFile'
import { importPatientFeedFile, setPatientCsvGateIfNeeded } from './importPatientFile'
import { importStatusToSynthetic } from './importStatusMap'
import { persistFileProgress } from './persistFileProgress'

const SUNO_CODE = EHR_SYSTEM_BY_KEY.get('suno')!.code

function sortCandidates(a: FeedCandidate, b: FeedCandidate): number {
  const ia = feedImportOrder.indexOf(a.kind)
  const ib = feedImportOrder.indexOf(b.kind)
  const sa = ia === -1 ? Number.MAX_SAFE_INTEGER : ia
  const sb = ib === -1 ? Number.MAX_SAFE_INTEGER : ib
  if (sa !== sb) return sa - sb
  return a.nightKey.localeCompare(b.nightKey)
}

async function loadKindWindows(
  dataSource: DataSource,
  practiceId: string,
  kind: string,
): Promise<SyntheticWindow[]> {
  const files = await dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where('f.suno_practice_id = :practiceId', { practiceId })
    .andWhere('f.kind = :kind', { kind })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.status = :ok')
    .getMany()
  const windows: SyntheticWindow[] = []
  for (const file of files) {
    if (file.drop?.deliveryId == null) continue
    const nightKey = nightKeyFromDeliveryId(file.drop.deliveryId)
    if (nightKey == null) continue
    windows.push({
      kind,
      windowFrom: new Date(`${nightKey}T00:00:00.000Z`),
      status: importStatusToSynthetic(file.importStatus),
    })
  }
  return windows
}

async function parentPatientStatus(
  dataSource: DataSource,
  practiceId: string,
  nightKey: string,
): Promise<ReturnType<typeof importStatusToSynthetic> | null> {
  const files = await dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where('f.suno_practice_id = :practiceId', { practiceId })
    .andWhere('f.kind = :kind', { kind: 'patient' })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.status = :ok')
    .getMany()
  const match = files.find((f) => {
    if (f.drop?.deliveryId == null) return false
    return nightKeyFromDeliveryId(f.drop.deliveryId) === nightKey
  })
  if (match == null) return null
  return importStatusToSynthetic(match.importStatus)
}

export async function importPendingFeedFiles(opts: {
  dataSource: DataSource
  org: Org
  connection: OrgEhrConnection
  run: CdrIngestionRun
  splitGet: SunoSplitGetStore
  onHeartbeat: () => Promise<void>
  now?: () => Date
  budgetMs?: number
}): Promise<void> {
  const practiceId = opts.org.ehrPracticeId
  if (practiceId == null || !orgClaimsSunoPractice(opts.org, practiceId, SUNO_CODE)) return

  const nowFn = opts.now ?? (() => new Date())
  const deadlineMs = nowFn().getTime() + (opts.budgetMs ?? FEED_IMPORT_TICK_BUDGET_MS)
  const candidates = (await listFeedImportCandidates(opts.dataSource, practiceId)).sort(sortCandidates)

  const patients = candidates.filter((c) => c.kind === 'patient')
  const appointments = candidates.filter((c) => c.kind === 'appointment')

  for (const candidate of [...patients, ...appointments]) {
    if (nowFn().getTime() >= deadlineMs) break
    if (candidate.kind === 'appointment') {
      const parent = await parentPatientStatus(opts.dataSource, practiceId, candidate.nightKey)
      if (parentFileWait(parent) === 'wait') continue
    }

    const result =
      candidate.kind === 'patient'
        ? await importPatientFeedFile({
            dataSource: opts.dataSource,
            orgId: opts.org.id,
            ehrSystem: SUNO_CODE,
            runId: String(opts.run.id),
            candidate,
            splitGet: opts.splitGet,
            deadlineMs,
            now: nowFn,
            onHeartbeat: opts.onHeartbeat,
            onApplied: async (n) => {
              await setPatientCsvGateIfNeeded(
                opts.dataSource,
                opts.connection.id,
                opts.connection.patientCsvImportedAt,
                n,
              )
              if (opts.connection.patientCsvImportedAt == null && n >= 1) {
                opts.connection.patientCsvImportedAt = new Date()
              }
            },
          })
        : await importAppointmentFeedFile({
            dataSource: opts.dataSource,
            orgId: opts.org.id,
            ehrSystem: SUNO_CODE,
            runId: String(opts.run.id),
            candidate,
            splitGet: opts.splitGet,
            deadlineMs,
            now: nowFn,
            onHeartbeat: opts.onHeartbeat,
          })

    if (result.headerError != null) {
      await opts.dataSource.transaction(async (manager) => {
        await persistFileProgress(manager, candidate.file.id, {
          importStatus: 'gap',
          importCursorRow: null,
          appliedRowCount: result.applied,
          deferredRowCount: result.deferred,
          rowErrorCount: result.rowErrors,
        })
      })
      continue
    }

    if (!result.reachedEof) continue

    const outcome = fileApplyOutcome({
      rowCount: candidate.file.rowCount,
      hardEdgeMisses: result.deferred,
      rowErrors: result.rowErrors,
    })
    if (
      !feedThreeCountOk({
        rowCount: candidate.file.rowCount,
        applied: result.applied,
        deferred: result.deferred,
        rowErrors: result.rowErrors,
        skipped: result.skipped,
      })
    ) {
      console.error(
        `[suno-feed] three-count mismatch file=${candidate.file.slug} rowCount=${candidate.file.rowCount} applied=${result.applied} deferred=${result.deferred} row_error=${result.rowErrors} skipped=${result.skipped}`,
      )
    }

    const windows = agePendingWindows(
      await loadKindWindows(opts.dataSource, practiceId, candidate.kind),
      nowFn(),
    )
    const aged = windows.find((w) => w.windowFrom.getTime() === candidate.windowFrom.getTime())
    const decision = eofImportPersist({
      headerError: false,
      agedGap: aged?.status === 'gap',
      deferred: result.deferred,
      windowConsumed: outcome.windowConsumed,
      canConsume: canConsumeWindow(windows, {
        kind: candidate.kind,
        windowFrom: candidate.windowFrom,
      }),
    })

    await opts.dataSource.transaction(async (manager) => {
      await persistFileProgress(manager, candidate.file.id, {
        importStatus: decision.importStatus,
        importCursorRow: decision.resetCursor ? null : result.lastProcessedRow,
        appliedRowCount: result.applied,
        deferredRowCount: result.deferred,
        rowErrorCount: result.rowErrors,
        importedAt: decision.importStatus === 'consumed' ? new Date() : candidate.file.importedAt,
      })
    })
  }
}
