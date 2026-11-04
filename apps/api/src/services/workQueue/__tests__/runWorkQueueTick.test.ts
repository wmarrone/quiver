import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import type { DataSource } from 'typeorm'

const { LostOrgIngestLeaseError } = vi.hoisted(() => {
  class LostOrgIngestLeaseError extends Error {
    constructor(orgId: number, holder: string) {
      super(`Lost ingest lease for org ${orgId} holder ${holder}`)
      this.name = 'LostOrgIngestLeaseError'
    }
  }
  return { LostOrgIngestLeaseError }
})

import {
  acquireOrgIngestLease,
  releaseAllLeasesForHolder,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../../cdr/orgIngestLease'
import {
  finishWorkItem,
  heartbeatRunningWork,
  interruptRunningForHolder,
  listDuePendingWork,
  markWorkRunning,
  reclaimStaleRunningWork,
  releaseOrphanWorkQueueLeases,
} from '../scheduledWorkQueue'
import { releaseCohortRecomputeLock } from '../../rpt/cohortRecomputeLock'
import { runScheduledWorkHandler } from '../scheduledWorkHandlers'
import {
  resetWorkQueueAcceptingForTests,
  runWorkQueueTick,
  shutdownWorkQueue,
  stopAcceptingWorkQueue,
} from '../runWorkQueueTick'

vi.mock('../../cdr/orgIngestLease', () => ({
  LostOrgIngestLeaseError,
  acquireOrgIngestLease: vi.fn(),
  releaseOrgIngestLease: vi.fn().mockResolvedValue(undefined),
  renewOrgIngestLease: vi.fn().mockResolvedValue(undefined),
  releaseAllLeasesForHolder: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../scheduledWorkQueue', () => ({
  COHORT_RECOMPUTE_WORK_KIND: 'rpt.patient_cohorts_recompute',
  listDuePendingWork: vi.fn(),
  markWorkRunning: vi.fn(),
  finishWorkItem: vi.fn().mockResolvedValue(true),
  heartbeatRunningWork: vi.fn().mockResolvedValue(undefined),
  interruptRunningForHolder: vi.fn().mockResolvedValue(undefined),
  reclaimStaleRunningWork: vi.fn().mockResolvedValue(undefined),
  releaseOrphanWorkQueueLeases: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../noahEs/noahEsEventCatchUp', () => ({
  prepareNoahEsEventCatchUp: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../noahEs/noahEsEventDrain', () => ({
  reclaimRunningNoahEsEvents: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../rpt/cohortRecomputeLock', () => ({
  releaseCohortRecomputeLock: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../scheduledWorkHandlers', () => ({
  runScheduledWorkHandler: vi.fn(),
  handlerFailureCode: () => 'handler_failed',
  workOutcomeFailed: (outcome: string) =>
    outcome === 'handler_failed' || outcome === 'unknown_kind',
}))

const acquire = vi.mocked(acquireOrgIngestLease)
const renew = vi.mocked(renewOrgIngestLease)
const release = vi.mocked(releaseOrgIngestLease)
const releaseOrphans = vi.mocked(releaseOrphanWorkQueueLeases)
const reclaim = vi.mocked(reclaimStaleRunningWork)
const listDue = vi.mocked(listDuePendingWork)
const mark = vi.mocked(markWorkRunning)
const finish = vi.mocked(finishWorkItem)
const runHandler = vi.mocked(runScheduledWorkHandler)

const item = {
  id: 7,
  slug: 'work',
  orgId: 4,
  kind: 'vcp.precompute' as const,
  payload: {},
  attempt: 0,
  requestedByUserId: null,
  origin: 'operator',
  actingAsUserId: null,
}

function deps() {
  return {
    dataSource: {} as DataSource,
    platformSettings: {
      getWorkQueueMaxConcurrentHeavy: vi.fn().mockResolvedValue(1),
      getNoahEsEventCatchUpOrgBatch: vi.fn().mockResolvedValue(8),
    },
    secrets: {} as never,
    encryptedFields: {} as never,
    holderId: 'worker-1',
    now: () => new Date('2026-09-22T15:00:00.000Z'),
  }
}

describe('runWorkQueueTick', () => {
  beforeEach(() => {
    resetWorkQueueAcceptingForTests()
    acquire.mockReset()
    renew.mockReset()
    renew.mockResolvedValue(undefined)
    release.mockClear()
    releaseOrphans.mockClear()
    reclaim.mockClear()
    listDue.mockReset()
    mark.mockReset()
    finish.mockClear()
    runHandler.mockReset()
    listDue.mockResolvedValue([])
  })

  it('leaves a deferred heavy row pending without bumping the attempt', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: false, reason: 'already-running' })

    await runWorkQueueTick(deps() as never)

    expect(mark).not.toHaveBeenCalled()
    expect(finish).not.toHaveBeenCalled()
    expect(item.attempt).toBe(0)
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(
        '[work-queue] org=4 kind=vcp.precompute status=deferred skip=already-running',
      ),
    )
    log.mockRestore()
  })

  it('marks a thrown handler failed on that attempt', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValue(true)
    runHandler.mockRejectedValue(new Error('boom with a row value'))

    await runWorkQueueTick(deps() as never)

    expect(finish).toHaveBeenCalledWith(
      expect.anything(),
      item,
      'worker-1',
      'failed',
      'handler_failed',
      'handler_failed',
      expect.any(Date),
      null,
    )
    expect(release).toHaveBeenCalled()
    const logged = error.mock.calls.map((call) => call.join(' ')).join('\n')
    expect(logged).toContain('status=failed')
    expect(logged).not.toContain('row value')
    error.mockRestore()
  })

  it('fails an unknown kind instead of treating it as success', async () => {
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValue(true)
    runHandler.mockResolvedValue({ outcome: 'unknown_kind', counts: {} })

    await runWorkQueueTick(deps() as never)

    expect(finish).toHaveBeenCalledWith(
      expect.anything(),
      item,
      'worker-1',
      'failed',
      'unknown_kind',
      'unknown_kind',
      expect.any(Date),
      null,
    )
  })

  it('claims nothing when onlyOrgIds is empty and still reclaims every org', async () => {
    await runWorkQueueTick({ ...deps(), onlyOrgIds: [] } as never)

    expect(releaseOrphans).toHaveBeenCalledTimes(1)
    expect(reclaim).toHaveBeenCalledTimes(1)
    expect(listDue.mock.calls.length).toBeGreaterThan(0)
    for (const call of listDue.mock.calls) {
      expect(call[3]).toEqual(expect.objectContaining({ orgIds: [] }))
    }
    expect(mark).not.toHaveBeenCalled()
  })

  it('runs the follow-on row on the second drain of the same wake', async () => {
    const visit = { ...item, id: 9, kind: 'vcp.recompute_visit_dates' as const }
    const followOn = { ...item, id: 8 }
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([visit])
      .mockResolvedValueOnce([followOn])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValue(true)
    runHandler.mockResolvedValue({ outcome: 'succeeded', counts: {} })

    await runWorkQueueTick(deps() as never)

    expect(releaseOrphans).toHaveBeenCalledTimes(1)
    expect(runHandler).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      visit,
      expect.any(Function),
      expect.objectContaining({ holderId: 'worker-1' }),
    )
    expect(runHandler).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      followOn,
      expect.any(Function),
      expect.objectContaining({ holderId: 'worker-1' }),
    )
  })

  it('fails the row when the background lease is lost and does not log the driver error', async () => {
    vi.useFakeTimers()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    renew.mockRejectedValue(new LostOrgIngestLeaseError(4, 'worker-1'))
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValue(true)
    runHandler.mockImplementation(async (_ds, _item, throwIfLost) => {
      await vi.advanceTimersByTimeAsync(30_000)
      throwIfLost?.()
      return { outcome: 'succeeded', counts: {} }
    })

    try {
      await runWorkQueueTick(deps() as never)
      expect(finish).toHaveBeenCalledWith(
        expect.anything(),
        item,
        'worker-1',
        'failed',
        'lost_lease',
        'lost_lease',
        expect.any(Date),
        null,
      )
      const logged = error.mock.calls.map((call) => call.join(' ')).join('\n')
      expect(logged).toContain('outcome=lost_lease')
      expect(logged).not.toContain('Lost ingest lease')
    } finally {
      error.mockRestore()
      vi.useRealTimers()
    }
  })

  it('does not take a background lease for an unknown kind', async () => {
    const unknown = { ...item, kind: 'other.job' as never }
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([unknown])
      .mockResolvedValueOnce([])
    mark.mockResolvedValue(true)
    runHandler.mockResolvedValue({ outcome: 'unknown_kind', counts: {} })

    await runWorkQueueTick(deps() as never)

    expect(acquire).not.toHaveBeenCalled()
    expect(mark).toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
  })

  it('releases the lease when the claim loses the race and when release throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item, { ...item, id: 8 }])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    release.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('release down'))
    runHandler.mockResolvedValue({ outcome: 'succeeded', counts: {} })

    await runWorkQueueTick(deps() as never)

    expect(finish).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('lease-release-failed'))
    error.mockRestore()
  })

  it('logs a heartbeat failure that is not a lost lease and stops the drain when shutdown starts', async () => {
    vi.useFakeTimers()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(heartbeatRunningWork)
      .mockRejectedValueOnce(new Error('pulse down'))
      .mockResolvedValue(undefined)
    renew.mockRejectedValue(new Error('renew down'))
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item, { ...item, id: 11 }])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValue(true)
    runHandler.mockImplementation(async () => {
      stopAcceptingWorkQueue()
      await vi.advanceTimersByTimeAsync(60_000)
      return { outcome: 'succeeded', counts: {} }
    })
    try {
      await runWorkQueueTick(deps() as never)
      expect(mark).toHaveBeenCalledTimes(1)
      expect(error.mock.calls.map((call) => call.join(' ')).join('\n')).toContain(
        'heartbeat-failed',
      )
    } finally {
      error.mockRestore()
      vi.useRealTimers()
      resetWorkQueueAcceptingForTests()
    }
  })

  it('uses the wall clock and skips a renew after the lease is already lost', async () => {
    vi.useFakeTimers()
    listDue
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([item])
      .mockResolvedValueOnce([])
    acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mark.mockResolvedValue(true)
    renew
      .mockResolvedValueOnce(undefined)
      .mockRejectedValue(new LostOrgIngestLeaseError(4, 'worker-1'))
    runHandler.mockImplementation(async () => {
      await vi.advanceTimersByTimeAsync(90_000)
      return { outcome: 'succeeded', counts: {} }
    })
    const withoutClock = deps() as { now?: () => Date }
    delete withoutClock.now
    try {
      await runWorkQueueTick(withoutClock as never)
      expect(renew).toHaveBeenCalled()
      expect(finish).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('finishes a cohort row before releasing its lock', async () => {
    const order: string[] = []
    const cohort = {
      ...item,
      id: 11,
      kind: 'rpt.patient_cohorts_recompute' as const,
      payload: {
        lockHolder: 'lock-1',
        from: '2026-01',
        to: '2026-01',
        actorUserId: 1,
        actorOrgId: 1,
        effectiveOrgId: 4,
        actingAsUserId: null,
        oldVersion: DEFINITION_VERSION,
        newVersion: DEFINITION_VERSION,
        environment: 'test',
        commitSha: null,
        runSlug: 'runslugrunslugrunslug1',
      },
    }
    listDue.mockImplementation(async (_ds, _now, _limit, filter?: { kind?: string }) =>
      filter?.kind === 'rpt.patient_cohorts_recompute' ? [cohort] : [],
    )
    mark.mockResolvedValue(true)
    finish.mockImplementation(async () => {
      order.push('finish')
      return true
    })
    vi.mocked(releaseCohortRecomputeLock).mockImplementation(async () => {
      order.push('release')
    })
    runHandler.mockResolvedValue({
      outcome: 'completed',
      counts: { monthsVisited: 1, rowsDeleted: 0, rowsInserted: 0 },
    })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runWorkQueueTick(deps() as never)
      expect(order).toEqual(['finish', 'release'])
    } finally {
      log.mockRestore()
    }
  })
})

describe('shutdownWorkQueue', () => {
  it('records the interruption and releases the holder lease', async () => {
    await shutdownWorkQueue({} as DataSource, 'worker-1')
    expect(interruptRunningForHolder).toHaveBeenCalledWith(
      expect.anything(),
      'worker-1',
      'shutdown',
      expect.any(Date),
    )
    expect(releaseAllLeasesForHolder).toHaveBeenCalledWith(expect.anything(), 'worker-1')
  })
})
