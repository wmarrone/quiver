import type { DataSource } from 'typeorm'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseAllLeasesForHolder,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../cdr/orgIngestLease'
import { interruptInFlightIngests } from '../cdr/ingestRunRegistry'
import {
  COHORT_RECOMPUTE_WORK_KIND,
  finishWorkItem,
  heartbeatRunningWork,
  interruptRunningForHolder,
  listDuePendingWork,
  markWorkRunning,
  reclaimStaleRunningWork,
  releaseOrphanWorkQueueLeases,
  type ClaimedWorkItem,
} from './scheduledWorkQueue'
import { cohortRecomputePayloadSchema, scheduledWorkWeight } from './scheduledWorkPayload'
import { releaseCohortRecomputeLock } from '../rpt/cohortRecomputeLock'
import { setActiveWorkQueueHolder } from './workQueueHolder'
import {
  handlerFailureCode,
  runScheduledWorkHandler,
  workOutcomeFailed,
} from './scheduledWorkHandlers'

const HEARTBEAT_MS = 30_000
const UNUSED_SUNO_CAPS = { maxConcurrent: 1, maxConcurrentHeavy: 1 }

let accepting = true

export function stopAcceptingWorkQueue(): void {
  accepting = false
}

export function resetWorkQueueAcceptingForTests(): void {
  accepting = true
}

export type WorkQueueTickDeps = {
  dataSource: DataSource
  platformSettings: PlatformSettingsService
  secrets: SecretsLoader
  encryptedFields: EncryptedFieldService
  holderId: string
  now?: () => Date
  /**
   * When set, the tick claims only these orgs. Production leaves it unset.
   * Tests pass it so a tick does not rewrite another org's rows.
   */
  onlyOrgIds?: readonly number[]
}

export async function runWorkQueueTick(deps: WorkQueueTickDeps): Promise<void> {
  const nowFn = deps.now ?? (() => new Date())
  setActiveWorkQueueHolder(deps.holderId)
  const heldOrgs = new Set<number>()
  const lostByOrg = new Map<number, LostOrgIngestLeaseError>()
  const timer = setInterval(() => {
    void pulse(deps, heldOrgs, lostByOrg, nowFn()).catch(() => {
      console.error('[work-queue] heartbeat-failed')
    })
  }, HEARTBEAT_MS)
  timer.unref?.()

  try {
    await releaseOrphanWorkQueueLeases(deps.dataSource, nowFn())
    await reclaimStaleRunningWork(deps.dataSource, nowFn())
    const { prepareNoahEsEventCatchUp } = await import('../noahEs/noahEsEventCatchUp.js')
    await prepareNoahEsEventCatchUp({
      dataSource: deps.dataSource,
      platformSettings: deps.platformSettings,
      secrets: deps.secrets,
      encryptedFields: deps.encryptedFields,
      now: nowFn(),
    })
    await drainDue(deps, heldOrgs, lostByOrg, nowFn, 'noah_es.drain_events')
    await drainDue(deps, heldOrgs, lostByOrg, nowFn, COHORT_RECOMPUTE_WORK_KIND)
    await drainDue(deps, heldOrgs, lostByOrg, nowFn)
    await drainDue(deps, heldOrgs, lostByOrg, nowFn)
  } finally {
    setActiveWorkQueueHolder(null)
    clearInterval(timer)
  }
}

async function pulse(
  deps: WorkQueueTickDeps,
  heldOrgs: Set<number>,
  lostByOrg: Map<number, LostOrgIngestLeaseError>,
  now: Date,
): Promise<void> {
  await heartbeatRunningWork(deps.dataSource, deps.holderId, now)
  for (const orgId of heldOrgs) {
    if (lostByOrg.has(orgId)) continue
    try {
      await renewOrgIngestLease(deps.dataSource, orgId, deps.holderId, { now })
    } catch (err) {
      if (err instanceof LostOrgIngestLeaseError) {
        lostByOrg.set(orgId, err)
        console.error(`[work-queue] org=${orgId} status=failed outcome=lost_lease`)
        continue
      }
      console.error(`[work-queue] org=${orgId} heartbeat-failed`)
    }
  }
}

async function drainDue(
  deps: WorkQueueTickDeps,
  heldOrgs: Set<number>,
  lostByOrg: Map<number, LostOrgIngestLeaseError>,
  nowFn: () => Date,
  onlyKind?: string,
): Promise<void> {
  const limit =
    onlyKind == null || onlyKind === COHORT_RECOMPUTE_WORK_KIND
      ? 8
      : await deps.platformSettings.getNoahEsEventCatchUpOrgBatch()
  const due = await listDuePendingWork(deps.dataSource, nowFn(), limit, {
    ...(onlyKind == null
      ? { excludeKinds: ['noah_es.drain_events', COHORT_RECOMPUTE_WORK_KIND] }
      : { kind: onlyKind }),
    ...(deps.onlyOrgIds != null && deps.onlyOrgIds.length > 0 ? { orgIds: deps.onlyOrgIds } : {}),
  })
  for (const item of due) {
    if (accepting === false) return
    await runOne(deps, item, heldOrgs, lostByOrg, nowFn)
  }
}

async function runOne(
  deps: WorkQueueTickDeps,
  item: ClaimedWorkItem,
  heldOrgs: Set<number>,
  lostByOrg: Map<number, LostOrgIngestLeaseError>,
  nowFn: () => Date,
): Promise<void> {
  const heavy = scheduledWorkWeight(item.kind) === 'heavy'
  if (heavy) {
    const heavyCap = await deps.platformSettings.getWorkQueueMaxConcurrentHeavy()
    const acquired = await acquireOrgIngestLease(deps.dataSource, {
      orgId: item.orgId,
      holder: deps.holderId,
      class: 'background',
      countTowardCap: false,
      caps: UNUSED_SUNO_CAPS,
      backgroundCap: heavyCap,
      now: nowFn(),
    })
    if (!acquired.ok) {
      console.log(
        `[work-queue] org=${item.orgId} kind=${item.kind} status=deferred skip=${acquired.reason}`,
      )
      return
    }
    heldOrgs.add(item.orgId)
  }
  const marked = await markWorkRunning(deps.dataSource, item, deps.holderId, nowFn())
  if (!marked) {
    heldOrgs.delete(item.orgId)
    if (heavy) await releaseOrgIngestLease(deps.dataSource, item.orgId, deps.holderId)
    return
  }
  const throwIfLostLease = (): void => {
    const lost = lostByOrg.get(item.orgId)
    if (lost != null) throw lost
  }
  const cohortHolder = cohortLockHolder(item)
  try {
    const result = await runScheduledWorkHandler(deps.dataSource, item, throwIfLostLease, {
      holderId: deps.holderId,
      secrets: deps.secrets,
      encryptedFields: deps.encryptedFields,
    })
    const failed = workOutcomeFailed(result.outcome)
    await finishWorkItem(
      deps.dataSource,
      item,
      deps.holderId,
      failed ? 'failed' : 'succeeded',
      result.outcome,
      failed ? (result.outcome === 'unknown_kind' ? 'unknown_kind' : handlerFailureCode()) : null,
      nowFn(),
      failed ? null : result.counts,
    )
    console.log(
      `[work-queue] org=${item.orgId} kind=${item.kind} status=${failed ? 'failed' : 'succeeded'} outcome=${result.outcome}`,
    )
  } catch (err) {
    const lost = err instanceof LostOrgIngestLeaseError
    const code = lost ? 'lost_lease' : handlerFailureCode()
    await finishWorkItem(
      deps.dataSource,
      item,
      deps.holderId,
      'failed',
      lost ? 'lost_lease' : 'handler_failed',
      code,
      nowFn(),
      null,
    )
    console.error(`[work-queue] org=${item.orgId} kind=${item.kind} status=failed outcome=${code}`)
  } finally {
    if (cohortHolder != null) {
      await releaseCohortRecomputeLock(deps.dataSource, item.orgId, cohortHolder)
    }
    heldOrgs.delete(item.orgId)
    if (heavy) {
      try {
        await releaseOrgIngestLease(deps.dataSource, item.orgId, deps.holderId)
      } catch {
        console.error(`[work-queue] org=${item.orgId} lease-release-failed`)
      }
    }
  }
}

function cohortLockHolder(item: ClaimedWorkItem): string | null {
  if (item.kind !== COHORT_RECOMPUTE_WORK_KIND) return null
  const parsed = cohortRecomputePayloadSchema.safeParse(item.payload)
  return parsed.success ? parsed.data.lockHolder : null
}

export async function shutdownWorkQueue(dataSource: DataSource, holder: string): Promise<void> {
  stopAcceptingWorkQueue()
  await interruptInFlightIngests(dataSource)
  await interruptRunningForHolder(dataSource, holder, 'shutdown', new Date())
  const { reclaimRunningNoahEsEvents } = await import('../noahEs/noahEsEventDrain.js')
  await reclaimRunningNoahEsEvents(dataSource, holder)
  await releaseAllLeasesForHolder(dataSource, holder)
}
