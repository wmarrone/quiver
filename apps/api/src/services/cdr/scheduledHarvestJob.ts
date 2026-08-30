import type { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrScheduledHarvestLock } from '../../entities/CdrScheduledHarvestLock'
import type { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import { CdrHarvestService } from './CdrHarvestService'
import { isOrgDueForScheduledHarvest } from './autoSyncSchedule'
import { OrgIngestBusyError } from './ingestRunRegistry'
import {
  interruptRunningScheduledIncrementalIngests,
  interruptStaleRunningIngests,
  SCHEDULED_FULL_SOURCE_REF,
  SCHEDULED_INCREMENTAL_SOURCE_REF,
} from './staleIngestRuns'

export const SCHEDULED_HARVEST_LOCK_ID = 1
export const SCHEDULED_HARVEST_LOCK_LEASE_MS = 6 * 60 * 60 * 1000
export const SCHEDULED_FAILURE_PAUSE_THRESHOLD = 3

export function kindsSucceededFromErrorsSummary(errorsSummary: unknown): string[] {
  if (errorsSummary == null || typeof errorsSummary !== 'object') return []
  const raw = (errorsSummary as { kinds_succeeded?: unknown }).kinds_succeeded
  if (!Array.isArray(raw)) return []
  return raw.filter((k): k is string => typeof k === 'string')
}

/** Queued full walks must retry if the patient kind did not finish. */
export function shouldClearPendingFullResync(
  status: string,
  kindsSucceeded: readonly string[],
): boolean {
  return (status === 'succeeded' || status === 'partial') && kindsSucceeded.includes('patient')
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
  lockAcquired: boolean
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

/**
 * Acquire the single-row leased lock. Returns whether this process holds it,
 * and whether the previous lease was stale (caller should interrupt leftover
 * scheduled `running` rows).
 */
export async function tryAcquireScheduledHarvestLock(
  dataSource: DataSource,
  opts: { holder: string; leaseMs?: number; now?: Date },
): Promise<{ acquired: boolean; tookOverStale: boolean }> {
  const now = opts.now ?? new Date()
  const leaseMs = opts.leaseMs ?? SCHEDULED_HARVEST_LOCK_LEASE_MS
  const expiresAt = new Date(now.getTime() + leaseMs)

  return dataSource.transaction(async (manager) => {
    const txRepo = manager.getRepository(CdrScheduledHarvestLock)
    const row = await txRepo.findOne({
      where: { id: SCHEDULED_HARVEST_LOCK_ID },
      lock: { mode: 'pessimistic_write' },
    })

    if (row == null) {
      await txRepo.insert({
        id: SCHEDULED_HARVEST_LOCK_ID,
        holder: opts.holder,
        acquiredAt: now,
        expiresAt,
      })
      return { acquired: true, tookOverStale: false }
    }

    if (row.expiresAt.getTime() > now.getTime()) {
      return { acquired: false, tookOverStale: false }
    }

    await txRepo.update(
      { id: SCHEDULED_HARVEST_LOCK_ID },
      { holder: opts.holder, acquiredAt: now, expiresAt },
    )
    return { acquired: true, tookOverStale: true }
  })
}

export async function releaseScheduledHarvestLock(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  await dataSource.getRepository(CdrScheduledHarvestLock).delete({
    id: SCHEDULED_HARVEST_LOCK_ID,
    holder,
  })
}

/** Renews the lease only if this process still holds it. */
export async function renewScheduledHarvestLock(
  dataSource: DataSource,
  holder: string,
  opts: { now?: Date; leaseMs?: number } = {},
): Promise<void> {
  const now = opts.now ?? new Date()
  const leaseMs = opts.leaseMs ?? SCHEDULED_HARVEST_LOCK_LEASE_MS
  const result = await dataSource.getRepository(CdrScheduledHarvestLock).update(
    { id: SCHEDULED_HARVEST_LOCK_ID, holder },
    { expiresAt: new Date(now.getTime() + leaseMs) },
  )
  if ((result.affected ?? 0) === 0) {
    console.warn('[cdr-harvest] lock renew missed; lease may have been taken over', { holder })
  }
}

export async function listDueScheduledHarvestConnections(
  dataSource: DataSource,
  platformDefaultMinutes: number,
  now: Date,
  orgFilter?: { orgId?: number; orgSlug?: string },
): Promise<Array<{ org: Org; connection: OrgEhrConnection }>> {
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
  const due: Array<{ org: Org; connection: OrgEhrConnection }> = []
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

export async function runScheduledHarvestTick(
  deps: ScheduledHarvestJobDeps,
  options: { dryRun?: boolean; orgId?: number; orgSlug?: string } = {},
): Promise<ScheduledHarvestTickResult> {
  const nowFn = deps.now ?? (() => new Date())
  const now = nowFn()
  const holder = deps.holderId ?? `cdr-harvest-${randomUUID()}`
  const dryRun = options.dryRun === true

  if (dryRun) {
    // Read-only by contract: list what a real tick would harvest. No sweeper, no lock
    // takeover, no row writes — an operator inspecting the schedule must not mutate it.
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
    return { lockAcquired: false, holder: null, dryRun, results }
  }

  await interruptStaleRunningIngests(deps.dataSource, { now })

  const lock = await tryAcquireScheduledHarvestLock(deps.dataSource, { holder, now })
  if (!lock.acquired) {
    console.log('[cdr-harvest] lock not acquired; exiting')
    return { lockAcquired: false, holder: null, dryRun, results: [] }
  }

  if (lock.tookOverStale) {
    const n = await interruptRunningScheduledIncrementalIngests(deps.dataSource, { now })
    if (n > 0) {
      console.log(`[cdr-harvest] interrupted ${n} leftover scheduled running run(s)`)
    }
  }

  const results: ScheduledHarvestOrgResult[] = []
  try {
    const platformDefault = await deps.platformSettings.getAutoSyncIntervalMinutes()
    const due = await listDueScheduledHarvestConnections(deps.dataSource, platformDefault, now, {
      orgId: options.orgId,
      orgSlug: options.orgSlug,
    })

    const harvestService =
      deps.createHarvestService?.() ??
      new CdrHarvestService({
        dataSource: deps.dataSource,
        encryptedFields: deps.encryptedFields,
        platformSettings: deps.platformSettings,
      })

    for (const { org, connection } of due) {
      try {
        const queuedFull = connection.pendingFullResyncAt != null
        const mode = queuedFull ? 'full' : 'incremental'
        const { runSlug } = await harvestService.runHarvest(org.id, null, {
          mode,
          sourceRef: queuedFull ? SCHEDULED_FULL_SOURCE_REF : SCHEDULED_INCREMENTAL_SOURCE_REF,
          awaitCompletion: true,
          onHeartbeat: () => renewScheduledHarvestLock(deps.dataSource, holder),
        })

        const runRow = await deps.dataSource.getRepository(CdrIngestionRun).findOne({
          where: { slug: runSlug },
        })
        const status = (runRow?.status ?? 'failed') as ScheduledHarvestOrgResult['status']
        await recordScheduledOutcome(
          deps.dataSource,
          connection,
          status,
          nowFn(),
          kindsSucceededFromErrorsSummary(runRow?.errorsSummary),
        )

        results.push({ orgId: org.id, orgSlug: org.slug, status, runSlug })
        console.log(
          `[cdr-harvest] org=${org.slug} run=${runSlug} status=${status}` +
            ` seen=${runRow?.recordsSeen ?? 0} written=${runRow?.recordsWritten ?? 0}`,
        )
      } catch (err) {
        if (err instanceof OrgIngestBusyError) {
          results.push({
            orgId: org.id,
            orgSlug: org.slug,
            status: 'skipped',
            skipReason: 'already-running',
          })
          console.log(`[cdr-harvest] org=${org.slug} skipped already-running`)
          continue
        }
        const message = err instanceof Error ? err.message : String(err)
        await recordScheduledOutcome(deps.dataSource, connection, 'failed', nowFn())
        results.push({
          orgId: org.id,
          orgSlug: org.slug,
          status: 'failed',
          error: message,
        })
        // Keep `status=failed` in the message: the CloudWatch metric filter matches it.
        console.error(`[cdr-harvest] org=${org.slug} status=failed`, message)
      }
    }

    return { lockAcquired: true, holder, dryRun, results }
  } finally {
    await releaseScheduledHarvestLock(deps.dataSource, holder)
  }
}
