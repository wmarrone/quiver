import type { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { getAuthSystemAuditOrgId } from '../../config/env'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import type { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import { CdrHarvestService } from './CdrHarvestService'
import { isOrgDueForScheduledHarvest } from './autoSyncSchedule'
import { OrgIngestBusyError } from './ingestRunRegistry'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseOrgIngestLease,
  renewOrgIngestLease,
  type OrgIngestLeaseClass,
} from './orgIngestLease'
import {
  interruptStaleRunningIngests,
  SCHEDULED_INCREMENTAL_SOURCE_REF,
} from './staleIngestRuns'
import { orgNeedsBillingRemapFullLease } from './billingRemapGate'
import {
  drainFeedImportCandidates,
  hasInProgressFeedImport,
  listFeedImportCandidates,
} from './sunoFeed/feedCandidates'
import { tryCreateHarvestSplitGet } from './sunoSplit/createHarvestSplitGet'

export const SCHEDULED_FAILURE_PAUSE_THRESHOLD = 3

const CAP_BUSY_SKIP_REASONS = new Set(['concurrency-cap', 'heavy-cap', 'already-running'])

const HARVEST_AUDIT_IP = '127.0.0.1'
const HARVEST_AUDIT_PATH = '/internal/cdr-harvest'

export function kindsSucceededFromErrorsSummary(errorsSummary: unknown): string[] {
  if (errorsSummary == null || typeof errorsSummary !== 'object') return []
  const raw = (errorsSummary as { kinds_succeeded?: unknown }).kinds_succeeded
  if (!Array.isArray(raw)) return []
  return raw.filter((k): k is string => typeof k === 'string')
}

/** Queued due-now loop ends when a dual-write kind harvested this tick. */
export function shouldClearPendingFullResync(
  status: string,
  kindsSucceeded: readonly string[],
): boolean {
  return (
    (status === 'succeeded' || status === 'partial') &&
    (kindsSucceeded.includes('patient') ||
      kindsSucceeded.includes('visit') ||
      kindsSucceeded.includes('line_item'))
  )
}

export type ScheduledHarvestOrgResult = {
  orgId: number
  orgSlug: string
  status: 'succeeded' | 'partial' | 'failed' | 'interrupted' | 'skipped'
  runSlug?: string
  skipReason?: string
  error?: string
}

export type ScheduledHarvestTickResult = {
  holder: string | null
  dryRun: boolean
  results: ScheduledHarvestOrgResult[]
}

export type ScheduledHarvestJobDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  createHarvestService?: () => CdrHarvestService
  now?: () => Date
  holderId?: string
}

type DueConnection = { org: Org; connection: OrgEhrConnection }

export async function listDueScheduledHarvestConnections(
  dataSource: DataSource,
  platformDefaultMinutes: number,
  now: Date,
  orgFilter?: { orgId?: number; orgSlug?: string },
): Promise<DueConnection[]> {
  const connRepo = dataSource.getRepository(OrgEhrConnection)
  const qb = connRepo
    .createQueryBuilder('c')
    .innerJoinAndSelect('c.org', 'org')
    .where('c.auto_sync_enabled = 1')
    .andWhere('c.auto_sync_paused_at IS NULL')
    .andWhere('c.last_test_status = :ok', { ok: 'success' })
    .andWhere('org.ehr_system IS NOT NULL')
    .andWhere('org.ehr_practice_id IS NOT NULL')

  if (orgFilter?.orgId != null) {
    qb.andWhere('c.org_id = :orgId', { orgId: orgFilter.orgId })
  }
  if (orgFilter?.orgSlug != null) {
    qb.andWhere('org.slug = :slug', { slug: orgFilter.orgSlug })
  }

  const rows = await qb.getMany()
  const forceOrg = orgFilter?.orgId != null || orgFilter?.orgSlug != null
  const due: DueConnection[] = []
  for (const connection of rows) {
    const org = connection.org
    if (org == null) continue
    // `--org` ignores the due clock but still requires enabled / not paused / test ok.
    if (forceOrg || isOrgDueForScheduledHarvest(connection, platformDefaultMinutes, now)) {
      due.push({ org, connection })
    }
  }
  return due
}

async function recordScheduledOutcome(
  dataSource: DataSource,
  connection: OrgEhrConnection,
  status: string,
  now: Date,
  kindsSucceeded: readonly string[] = [],
): Promise<void> {
  const success = status === 'succeeded' || status === 'partial'
  const clearQueuedFull = shouldClearPendingFullResync(status, kindsSucceeded)
  connection.lastScheduledFinishedAt = now
  if (success) {
    connection.lastScheduledSuccessAt = now
    connection.scheduledFailureStreak = 0
    connection.autoSyncPausedAt = null
    connection.autoSyncPauseReason = null
    if (clearQueuedFull) {
      connection.pendingFullResyncAt = null
    }
  } else {
    connection.scheduledFailureStreak = (connection.scheduledFailureStreak ?? 0) + 1
    if (connection.scheduledFailureStreak >= SCHEDULED_FAILURE_PAUSE_THRESHOLD) {
      connection.autoSyncPausedAt = now
      connection.autoSyncPauseReason = 'consecutive_failures'
    }
  }
  // Column-scoped update, not `save(connection)`: this entity was loaded before the
  // harvest ran, so saving it whole would write back the pre-harvest `harvest_state`
  // and last-sync columns and silently undo the watermark the run just advanced.
  await dataSource.getRepository(OrgEhrConnection).update(connection.id, {
    lastScheduledFinishedAt: connection.lastScheduledFinishedAt,
    lastScheduledSuccessAt: connection.lastScheduledSuccessAt,
    scheduledFailureStreak: connection.scheduledFailureStreak,
    autoSyncPausedAt: connection.autoSyncPausedAt,
    autoSyncPauseReason: connection.autoSyncPauseReason,
    ...(clearQueuedFull ? { pendingFullResyncAt: null } : {}),
  })
}

export function feedDrainSkipResidualFromErrorsSummary(errorsSummary: unknown): boolean | null {
  if (errorsSummary == null || typeof errorsSummary !== 'object') return null
  const raw = (errorsSummary as { feed_drain?: { skipResidual?: unknown } }).feed_drain
  if (raw == null || typeof raw !== 'object') return null
  if (typeof raw.skipResidual !== 'boolean') return null
  return raw.skipResidual
}

/** Clear only on remaining 0 and explicit skipResidual === false. Missing field retains. */
export function shouldClearPendingFileImport(opts: {
  remaining: number
  status: string
  errorsSummary: unknown
}): boolean {
  if (opts.remaining > 0) return false
  if (opts.status !== 'succeeded' && opts.status !== 'partial') return false
  return feedDrainSkipResidualFromErrorsSummary(opts.errorsSummary) === false
}

async function maybeClearPendingFileImport(
  dataSource: DataSource,
  org: Org,
  connection: OrgEhrConnection,
  run: { status: string; errorsSummary: unknown },
): Promise<void> {
  if (connection.pendingFileImportAt == null) return
  const practiceId = org.ehrPracticeId
  if (practiceId == null) return
  const remaining = drainFeedImportCandidates(await listFeedImportCandidates(dataSource, practiceId))
  if (
    !shouldClearPendingFileImport({
      remaining: remaining.length,
      status: run.status,
      errorsSummary: run.errorsSummary,
    })
  ) {
    return
  }
  connection.pendingFileImportAt = null
  await dataSource.getRepository(OrgEhrConnection).update(connection.id, {
    pendingFileImportAt: null,
  })
}

function logSkip(orgSlug: string, reason: string): void {
  console.log(`[cdr-harvest] org=${orgSlug} status=skipped skip=${reason}`)
}

function isCapBusySkip(result: ScheduledHarvestOrgResult): boolean {
  return (
    result.status === 'skipped' &&
    result.skipReason != null &&
    CAP_BUSY_SKIP_REASONS.has(result.skipReason)
  )
}

function logTickAllSkippedIfNeeded(
  dueCount: number,
  results: ScheduledHarvestOrgResult[],
): void {
  if (dueCount === 0 || results.length === 0) return
  if (!results.every(isCapBusySkip)) return
  console.log(`[cdr-harvest] tick-all-skipped due=${dueCount} harvested=0`)
}

async function auditScheduledHarvestTickStart(
  dataSource: DataSource,
  holder: string,
  dueOrgCount: number,
): Promise<void> {
  const systemOrgId = getAuthSystemAuditOrgId()
  await appendAuditEvent(dataSource, {
    action: CDR_AUDIT_ACTIONS.scheduledHarvest.tickStart,
    actorUserId: null,
    actorOrgId: systemOrgId,
    effectiveOrgId: systemOrgId,
    resourceType: 'cdr_scheduled_harvest',
    resourceId: systemOrgId,
    details: {
      holder,
      dueOrgCount,
    },
    ipAddress: HARVEST_AUDIT_IP,
    requestPath: HARVEST_AUDIT_PATH,
    requestMethod: 'POST',
  })
}

async function auditScheduledHarvestOrgTerminal(
  dataSource: DataSource,
  result: ScheduledHarvestOrgResult,
): Promise<void> {
  const details: Record<string, unknown> = {
    orgSlug: result.orgSlug,
    status: result.status,
    sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
  }
  if (result.runSlug != null) details.runSlug = result.runSlug
  if (result.skipReason != null) details.skipReason = result.skipReason
  await appendAuditEvent(dataSource, {
    action: CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
    actorUserId: null,
    actorOrgId: getAuthSystemAuditOrgId(),
    effectiveOrgId: result.orgId,
    resourceType: 'org',
    resourceId: result.orgId,
    details,
    ipAddress: HARVEST_AUDIT_IP,
    requestPath: HARVEST_AUDIT_PATH,
    requestMethod: 'POST',
  })
}

async function auditScheduledHarvestOrgTerminals(
  dataSource: DataSource,
  results: ScheduledHarvestOrgResult[],
): Promise<void> {
  for (const row of results) {
    try {
      await auditScheduledHarvestOrgTerminal(dataSource, row)
    } catch (err) {
      // Must not reject the tick or bump the failure streak. Do not log status=failed.
      console.error(`[cdr-harvest] org=${row.orgSlug} audit-terminal-failed`, err)
    }
  }
}

async function harvestDueOrg(opts: {
  dataSource: DataSource
  harvestService: CdrHarvestService
  holder: string
  nowFn: () => Date
  caps: { maxConcurrent: number; maxConcurrentHeavy: number }
  item: DueConnection
  onAcquired: () => void
}): Promise<ScheduledHarvestOrgResult> {
  const { org, connection } = opts.item
  const inProgressFeed =
    org.ehrPracticeId != null &&
    (await hasInProgressFeedImport(
      opts.dataSource,
      org.ehrPracticeId,
      connection.billingIdsRemappedAt,
    ))
  const remapFull = await orgNeedsBillingRemapFullLease(opts.dataSource, {
    orgId: org.id,
    sunoPracticeId: org.ehrPracticeId,
    billingIdsRemappedAt: connection.billingIdsRemappedAt,
  })
  const leaseClass: OrgIngestLeaseClass = inProgressFeed || remapFull ? 'full' : 'incremental'
  let held = false

  try {
    const acquired = await acquireOrgIngestLease(opts.dataSource, {
      orgId: org.id,
      holder: opts.holder,
      class: leaseClass,
      countTowardCap: true,
      caps: opts.caps,
      now: opts.nowFn(),
    })
    opts.onAcquired()
    if (!acquired.ok) {
      logSkip(org.slug, acquired.reason)
      return {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped',
        skipReason: acquired.reason,
      }
    }
    held = true

    const splitGet = tryCreateHarvestSplitGet()
    if (splitGet == null) {
      console.error(`[cdr-harvest] org=${org.slug} skip=feed-split-get-unavailable`)
    }

    const { runSlug } = await opts.harvestService.runHarvest(org.id, null, {
      mode: 'incremental',
      sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
      awaitCompletion: true,
      leaseHeldByCaller: true,
      importPendingFeedFiles: true,
      drainUntilEmpty: connection.pendingFileImportAt != null,
      splitGet,
      onHeartbeat: () => renewOrgIngestLease(opts.dataSource, org.id, opts.holder),
    })

    const runRow = await opts.dataSource.getRepository(CdrIngestionRun).findOne({
      where: { slug: runSlug },
    })
    const status = (runRow?.status ?? 'failed') as ScheduledHarvestOrgResult['status']
    await recordScheduledOutcome(
      opts.dataSource,
      connection,
      status,
      opts.nowFn(),
      kindsSucceededFromErrorsSummary(runRow?.errorsSummary),
    )
    await maybeClearPendingFileImport(opts.dataSource, org, connection, {
      status,
      errorsSummary: runRow?.errorsSummary,
    })

    console.log(
      `[cdr-harvest] org=${org.slug} run=${runSlug} status=${status}` +
        ` seen=${runRow?.recordsSeen ?? 0} written=${runRow?.recordsWritten ?? 0}`,
    )
    return { orgId: org.id, orgSlug: org.slug, status, runSlug }
  } catch (err) {
    opts.onAcquired()
    if (err instanceof LostOrgIngestLeaseError) {
      console.log(`[cdr-harvest] org=${org.slug} status=interrupted skip=lost_lease`)
      return {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'interrupted',
        skipReason: 'lost_lease',
      }
    }
    if (err instanceof OrgIngestBusyError) {
      logSkip(org.slug, 'already-running')
      return {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped',
        skipReason: 'already-running',
      }
    }
    const message = err instanceof Error ? err.message : String(err)
    await recordScheduledOutcome(opts.dataSource, connection, 'failed', opts.nowFn())
    await maybeClearPendingFileImport(opts.dataSource, org, connection, {
      status: 'failed',
      errorsSummary: undefined,
    })
    // Keep `status=failed` in the message: the CloudWatch metric filter matches it.
    console.error(`[cdr-harvest] org=${org.slug} status=failed`, message)
    return {
      orgId: org.id,
      orgSlug: org.slug,
      status: 'failed',
      error: message,
    }
  } finally {
    if (held) {
      try {
        await releaseOrgIngestLease(opts.dataSource, org.id, opts.holder)
      } catch (err) {
        // Must not reject `finished`: Promise.all would then process.exit(1) the
        // harvest job and kill sibling orgs still walking. Lease sweeper / expiry
        // covers a stuck row. Do not log status=failed (CloudWatch alarm).
        console.error(`[cdr-harvest] org=${org.slug} lease-release-failed`, err)
      }
    }
  }
}

function launchDueWave(
  items: DueConnection[],
  run: (item: DueConnection, onAcquired: () => void) => Promise<ScheduledHarvestOrgResult>,
): { acquired: Promise<void>; finished: Promise<ScheduledHarvestOrgResult> }[] {
  return items.map((item) => {
    let resolveAcquired!: () => void
    const acquired = new Promise<void>((resolve) => {
      resolveAcquired = resolve
    })
    const finished = run(item, resolveAcquired).finally(() => {
      resolveAcquired()
    })
    return { acquired, finished }
  })
}

export async function runScheduledHarvestTick(
  deps: ScheduledHarvestJobDeps,
  options: { dryRun?: boolean; orgId?: number; orgSlug?: string } = {},
): Promise<ScheduledHarvestTickResult> {
  const nowFn = deps.now ?? (() => new Date())
  const now = nowFn()
  const holder = deps.holderId ?? `cdr-harvest-${randomUUID()}`
  const dryRun = options.dryRun === true

  if (dryRun) {
    // Read-only by contract: list what a real tick would harvest. No sweeper, no
    // leases, no latch, no row writes — an operator inspecting the schedule must
    // not mutate it.
    const platformDefault = await deps.platformSettings.getAutoSyncIntervalMinutes()
    const due = await listDueScheduledHarvestConnections(deps.dataSource, platformDefault, now, {
      orgId: options.orgId,
      orgSlug: options.orgSlug,
    })
    const results = due.map(({ org }) => {
      console.log(`[cdr-harvest] dry-run due org=${org.slug}`)
      return {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped' as const,
        skipReason: 'dry-run',
      }
    })
    return { holder: null, dryRun, results }
  }

  await interruptStaleRunningIngests(deps.dataSource, { now })

  const platformDefault = await deps.platformSettings.getAutoSyncIntervalMinutes()
  const caps = await deps.platformSettings.getScheduledHarvestCaps()
  const due = await listDueScheduledHarvestConnections(deps.dataSource, platformDefault, now, {
    orgId: options.orgId,
    orgSlug: options.orgSlug,
  })

  await auditScheduledHarvestTickStart(deps.dataSource, holder, due.length)

  const harvestService =
    deps.createHarvestService?.() ??
    new CdrHarvestService({
      dataSource: deps.dataSource,
      encryptedFields: deps.encryptedFields,
      platformSettings: deps.platformSettings,
    })

  const incrementals = due.filter((item) => item.connection.pendingFullResyncAt == null)
  const fulls = due.filter((item) => item.connection.pendingFullResyncAt != null)

  const runItem = (item: DueConnection, onAcquired: () => void) =>
    harvestDueOrg({
      dataSource: deps.dataSource,
      harvestService,
      holder,
      nowFn,
      caps,
      item,
      onAcquired,
    })

  const incrementalWave = launchDueWave(incrementals, runItem)
  await Promise.all(incrementalWave.map((row) => row.acquired))
  const fullWave = launchDueWave(fulls, runItem)
  await Promise.all(fullWave.map((row) => row.acquired))

  const finishedOrgs = [...incrementals, ...fulls]
  const settled = await Promise.allSettled([
    ...incrementalWave.map((row) => row.finished),
    ...fullWave.map((row) => row.finished),
  ])
  const results = settled.map((outcome, i) => {
    if (outcome.status === 'fulfilled') return outcome.value
    const org = finishedOrgs[i]!.org
    const message =
      outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
    console.error(`[cdr-harvest] org=${org.slug} status=failed`, message)
    return {
      orgId: org.id,
      orgSlug: org.slug,
      status: 'failed' as const,
      error: message,
    }
  })

  await auditScheduledHarvestOrgTerminals(deps.dataSource, results)
  logTickAllSkippedIfNeeded(due.length, results)

  return { holder, dryRun, results }
}
