import type { DataSource } from 'typeorm'
import { nightKeyFromDeliveryId, requireSunoEhrSystem, SAGE_BILLING_KINDS } from '@quiver/types'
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
  isDispatchKind,
  drainFeedImportCandidates,
  listFeedImportCandidates,
  orgClaimsSunoPractice,
  type FeedCandidate,
} from './feedCandidates'
import { FEED_DISPATCH_KINDS, FEED_IMPORT_TICK_BUDGET_MS } from './feedImportConstants'
import { orgHasBillingFacts, shouldSkipSaleItemHarvest } from '../billingRemapGate'
import {
  eofImportPersist,
  feedThreeCountOk,
  shouldAgeBillingWindowFromNightKey,
  shouldAgeHearingAidWindowFromNightKey,
} from './feedImportResult'
import { importAppointmentFeedFile } from './importAppointmentFile'
import { importBillingFeedFile, type BillingFeedKind } from './importBillingFeedFile'
import { importHearingAidFeedFile } from './importHearingAidFile'
import { importPatientFeedFile, setPatientCsvGateIfNeeded } from './importPatientFile'
import { importStatusToSynthetic } from './importStatusMap'
import { persistFileProgress } from './persistFileProgress'
import { isChicagoVcpHour } from './chicagoVcpHour'
import { parentKindFor } from './feedParentKind'
import { remapBillingIdsForOrg } from './remapBillingIds'

export type FeedWalkerPassResult = {
  budgetStopped: boolean
  remainingCandidateCount: number
  appliedThisPass: number
  walkerElapsedMs: number
}

function emptyWalkerPass(walkerElapsedMs: number): FeedWalkerPassResult {
  return {
    budgetStopped: false,
    remainingCandidateCount: 0,
    appliedThisPass: 0,
    walkerElapsedMs,
  }
}

const SUNO_CODE = requireSunoEhrSystem().code

const BILLING_KIND_SET = new Set<string>(SAGE_BILLING_KINDS)

function isBillingKind(kind: string): kind is BillingFeedKind {
  return BILLING_KIND_SET.has(kind)
}

function sortCandidates(a: FeedCandidate, b: FeedCandidate): number {
  const order = feedImportOrder.filter((k) => isDispatchKind(k))
  const ia = order.indexOf(a.kind)
  const ib = order.indexOf(b.kind)
  const sa = ia === -1 ? Number.MAX_SAFE_INTEGER : ia
  const sb = ib === -1 ? Number.MAX_SAFE_INTEGER : ib
  if (sa !== sb) return sa - sb
  return a.nightKey.localeCompare(b.nightKey)
}

async function loadKindWindows(
  dataSource: DataSource,
  practiceId: string,
  kind: string,
  opts: { ageNeverImportingBilling: boolean },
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
    if (
      (isBillingKind(kind) || kind === 'hearing_aid') &&
      !opts.ageNeverImportingBilling &&
      file.importStatus == null
    ) {
      continue
    }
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

async function parentKindStatus(
  dataSource: DataSource,
  practiceId: string,
  nightKey: string,
  parentKind: 'patient' | 'sale',
): Promise<ReturnType<typeof importStatusToSynthetic> | null> {
  const files = await dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where('f.suno_practice_id = :practiceId', { practiceId })
    .andWhere('f.kind = :kind', { kind: parentKind })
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
  /** Drain ticks skip held leftovers so a hash-skip re-walk cannot trip skipResidual. */
  drainUntilEmpty?: boolean
  onPatientCsvGateOpened?: (maxSourceUpdatedAt: Date | null) => void
}): Promise<FeedWalkerPassResult> {
  const nowFn = opts.now ?? (() => new Date())
  const startedMs = nowFn().getTime()
  const practiceId = opts.org.ehrPracticeId
  if (practiceId == null || !orgClaimsSunoPractice(opts.org, practiceId, SUNO_CODE)) {
    return emptyWalkerPass(0)
  }

  const deadlineMs = nowFn().getTime() + (opts.budgetMs ?? FEED_IMPORT_TICK_BUDGET_MS)
  let budgetStopped = false
  let appliedThisPass = 0

  if (opts.connection.billingIdsRemappedAt == null) {
    const remap = await remapBillingIdsForOrg({
      dataSource: opts.dataSource,
      orgId: opts.org.id,
      ehrSystem: SUNO_CODE,
      sunoPracticeId: practiceId,
      connectionId: opts.connection.id,
      billingIdsRemappedAt: opts.connection.billingIdsRemappedAt,
      splitGet: opts.splitGet,
      deadlineMs,
      now: nowFn,
      onHeartbeat: opts.onHeartbeat,
    })
    if (remap.status === 'noop-stamped' || remap.status === 'finished') {
      opts.connection.billingIdsRemappedAt = nowFn()
    }
    if (remap.status === 'budget-stop') {
      budgetStopped = true
    }
  }

  let candidates = (await listFeedImportCandidates(opts.dataSource, practiceId))
    .filter((c) => (FEED_DISPATCH_KINDS as readonly string[]).includes(c.kind))
    .sort(sortCandidates)
  if (opts.drainUntilEmpty === true) {
    candidates = drainFeedImportCandidates(candidates)
  }

  let billingFactsKnown: boolean | null =
    opts.connection.billingIdsRemappedAt == null ? null : false

  for (const candidate of candidates) {
    if (nowFn().getTime() >= deadlineMs) {
      budgetStopped = true
      break
    }
    if (isBillingKind(candidate.kind) && opts.connection.billingIdsRemappedAt == null) {
      continue
    }
    if (
      isBillingKind(candidate.kind) &&
      candidate.file.importStatus == null &&
      isChicagoVcpHour(nowFn())
    ) {
      continue
    }
    if (candidate.kind === 'hearing_aid') {
      if (opts.connection.patientCsvImportedAt == null) continue
      if (billingFactsKnown == null) {
        billingFactsKnown = await orgHasBillingFacts(opts.dataSource, opts.org.id)
      }
      if (
        shouldSkipSaleItemHarvest({
          billingIdsRemappedAt: opts.connection.billingIdsRemappedAt,
          hasBillingFacts: billingFactsKnown,
        })
      ) {
        continue
      }
      if (candidate.file.importStatus == null && isChicagoVcpHour(nowFn())) continue
    }
    if (candidate.file.sunoPracticeId !== practiceId) {
      console.error(
        `[suno-feed] skip file=${candidate.file.slug} practice mismatch claimed=${practiceId}`,
      )
      continue
    }

    const parentKind = parentKindFor(candidate.kind)
    if (parentKind != null) {
      const parent = await parentKindStatus(
        opts.dataSource,
        practiceId,
        candidate.nightKey,
        parentKind,
      )
      if (parentFileWait(parent) === 'wait') continue
    }

    const shared = {
      dataSource: opts.dataSource,
      orgId: opts.org.id,
      ehrSystem: SUNO_CODE,
      runId: String(opts.run.id),
      candidate,
      splitGet: opts.splitGet,
      deadlineMs,
      now: nowFn,
      onHeartbeat: opts.onHeartbeat,
    }
    let result
    if (candidate.kind === 'patient') {
      result = await importPatientFeedFile({
        ...shared,
        onApplied: async (n) => {
          const wasClosed = opts.connection.patientCsvImportedAt == null
          await setPatientCsvGateIfNeeded(
            opts.dataSource,
            opts.connection.id,
            opts.connection.patientCsvImportedAt,
            n,
          )
          if (wasClosed && n >= 1) {
            opts.connection.patientCsvImportedAt = new Date()
            opts.onPatientCsvGateOpened?.(candidate.file.maxSourceUpdatedAt ?? null)
          }
        },
      })
    } else if (candidate.kind === 'appointment') {
      result = await importAppointmentFeedFile(shared)
    } else if (candidate.kind === 'hearing_aid') {
      result = await importHearingAidFeedFile(shared)
    } else {
      result = await importBillingFeedFile({
        ...shared,
        kind: candidate.kind as BillingFeedKind,
      })
    }

    appliedThisPass += result.applied

    if (result.headerError != null) {
      await opts.dataSource.transaction(async (manager) => {
        await persistFileProgress(manager, candidate.file.id, {
          importStatus: 'gap',
          importCursorRow: null,
          appliedRowCount: result.applied,
          deferredRowCount: result.deferred,
          rowErrorCount: result.rowErrors,
          unattachedRowCount: result.unattached,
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
        unattached: result.unattached,
        skipped: result.skipped,
      })
    ) {
      console.error(
        `[suno-feed] three-count mismatch file=${candidate.file.slug} rowCount=${candidate.file.rowCount} applied=${result.applied} deferred=${result.deferred} row_error=${result.rowErrors} unattached=${result.unattached} skipped=${result.skipped}`,
      )
    }

    let windows: SyntheticWindow[]
    if (candidate.kind === 'hearing_aid') {
      const loaded = await loadKindWindows(opts.dataSource, practiceId, candidate.kind, {
        ageNeverImportingBilling: false,
      })
      windows = shouldAgeHearingAidWindowFromNightKey({
        importStatus: candidate.file.importStatus,
      })
        ? agePendingWindows(loaded, nowFn())
        : loaded
    } else if (
      isBillingKind(candidate.kind) &&
      !shouldAgeBillingWindowFromNightKey({
        billingIdsRemappedAt: opts.connection.billingIdsRemappedAt,
        importStatus: candidate.file.importStatus,
        reprocessRequestedAt: candidate.file.reprocessRequestedAt,
        importedAt: candidate.file.importedAt,
      })
    ) {
      windows = []
    } else {
      windows = agePendingWindows(
        await loadKindWindows(opts.dataSource, practiceId, candidate.kind, {
          ageNeverImportingBilling: false,
        }),
        nowFn(),
      )
    }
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
        unattachedRowCount: result.unattached,
        importedAt: decision.importStatus === 'consumed' ? new Date() : candidate.file.importedAt,
      })
    })
  }

  const remaining = drainFeedImportCandidates(
    await listFeedImportCandidates(opts.dataSource, practiceId),
  )
  return {
    budgetStopped,
    remainingCandidateCount: remaining.length,
    appliedThisPass,
    walkerElapsedMs: Math.max(0, nowFn().getTime() - startedMs),
  }
}
