import type { DataSource } from 'typeorm'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseAllLeasesForHolder,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../cdr/orgIngestLease'
import {
  finishWorkItem,
  heartbeatRunningWork,
  interruptRunningForHolder,
  listDuePendingWork,
  markWorkRunning,
  reclaimStaleRunningWork,
  releaseOrphanWorkQueueLeases,
  type ClaimedWorkItem,
} from './scheduledWorkQueue'
import { scheduledWorkWeight } from './scheduledWorkPayload'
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
  holderId: string
  now?: () => Date
}

export async function runWorkQueueTick(deps: WorkQueueTickDeps): Promise<void> {
  const nowFn = deps.now ?? (() => new Date())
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
    await drainDue(deps, heldOrgs, lostByOrg, nowFn)
    await drainDue(deps, heldOrgs, lostByOrg, nowFn)
  } finally {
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
): Promise<void> {
  const due = await listDuePendingWork(deps.dataSource, nowFn())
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
  try {
    const result = await runScheduledWorkHandler(deps.dataSource, item, throwIfLostLease)
    const failed = workOutcomeFailed(result.outcome)
    await finishWorkItem(
      deps.dataSource,
      item,
      deps.holderId,
      failed ? 'failed' : 'succeeded',
      result.outcome,
      failed
        ? result.outcome === 'unknown_kind'
          ? 'unknown_kind'
          : handlerFailureCode()
        : null,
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

export async function shutdownWorkQueue(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  stopAcceptingWorkQueue()
  await interruptRunningForHolder(dataSource, holder, 'shutdown', new Date())
  await releaseAllLeasesForHolder(dataSource, holder)
}
