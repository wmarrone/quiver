import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { LostOrgIngestLeaseError } from '../../cdr/orgIngestLease'
import type * as OrgIngestLeaseModule from '../../cdr/orgIngestLease'
import type * as RptProviderHoursServiceModule from '../../rpt/rptProviderHoursService'
import type * as RunGuardedCohortRecomputeModule from '../../rpt/runGuardedCohortRecompute'
import { precomputeAllOrgs } from '../precomputeVcpPlanner'

const mocks = vi.hoisted(() => ({
  listLocations: vi.fn(),
  materializeHours: vi.fn(),
  backfill: vi.fn(),
  cohort: vi.fn(),
  snapshot: vi.fn(),
  acquire: vi.fn(),
  renew: vi.fn(),
  release: vi.fn(),
  getMany: vi.fn(),
  andWhere: vi.fn(),
}))

vi.mock('../../rpt/rptProviderHoursService', async () => {
  const actual = await vi.importActual<typeof RptProviderHoursServiceModule>(
    '../../rpt/rptProviderHoursService',
  )
  return {
    ...actual,
    createRptProviderHoursService: () => ({
      listActiveLocationIds: mocks.listLocations,
      materializeRollupLocationHoursForMonths: mocks.materializeHours,
    }),
  }
})

vi.mock('../backfillVisitAnchorDates', () => ({
  backfillVisitAnchorDates: mocks.backfill,
}))

vi.mock('../../rpt/runGuardedCohortRecompute', async () => {
  const actual = await vi.importActual<typeof RunGuardedCohortRecomputeModule>(
    '../../rpt/runGuardedCohortRecompute',
  )
  return {
    ...actual,
    runGuardedCohortRecompute: mocks.cohort,
  }
})

vi.mock('../vcpPlannerMetricSnapshot', () => ({
  writeOrgPlannerMetricSnapshot: mocks.snapshot,
}))

vi.mock('../../cdr/orgIngestLease', async () => {
  const actual = await vi.importActual<typeof OrgIngestLeaseModule>('../../cdr/orgIngestLease')
  return {
    ...actual,
    acquireOrgIngestLease: mocks.acquire,
    renewOrgIngestLease: mocks.renew,
    releaseOrgIngestLease: mocks.release,
  }
})

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

function dataSource(): DataSource {
  const qb = {
    select: () => qb,
    where: () => qb,
    orderBy: () => qb,
    andWhere: mocks.andWhere.mockImplementation(() => qb),
    getMany: mocks.getMany,
  }
  return {
    getRepository: () => ({ createQueryBuilder: () => qb }),
    query: vi.fn().mockResolvedValue([{ n: 0, nulls: 0, minVersion: null }]),
  } as unknown as DataSource
}

describe('precomputeAllOrgs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listLocations.mockResolvedValue([1, 2])
    mocks.materializeHours.mockResolvedValue(3)
    mocks.backfill.mockResolvedValue(1)
    mocks.cohort.mockResolvedValue({
      outcome: 'completed',
      skipped: false,
      counts: { monthsVisited: 2, rowsDeleted: 0, rowsInserted: 0 },
      snapshotRows: 4,
    })
    mocks.snapshot.mockResolvedValue(4)
    mocks.acquire.mockResolvedValue({ ok: true, tookOverStale: false })
    mocks.renew.mockResolvedValue(undefined)
    mocks.release.mockResolvedValue(undefined)
    mocks.getMany.mockResolvedValue([{ id: 4, slug: 'practice', type: practiceType }])
  })

  it('filters by slug and id and ignores a blank slug and a non-practice org', async () => {
    mocks.getMany.mockResolvedValue([
      { id: 4, slug: 'practice', type: practiceType },
      { id: 9, slug: 'other', type: 0 },
    ])
    const dry = await precomputeAllOrgs(dataSource(), {
      orgSlug: 'practice',
      orgIds: [4],
      dryRun: true,
      trailingMonths: 1,
      asOf: new Date('2026-06-15T12:00:00.000Z'),
    })
    expect(mocks.andWhere).toHaveBeenCalled()
    expect(dry.orgIds).toEqual([4])
    expect(mocks.cohort).not.toHaveBeenCalled()
    expect(mocks.snapshot).not.toHaveBeenCalled()

    mocks.andWhere.mockClear()
    await precomputeAllOrgs(dataSource(), { orgSlug: '', dryRun: true, trailingMonths: 1 })
    expect(mocks.andWhere).not.toHaveBeenCalled()
  })

  it('skips the org when the background lease is busy', async () => {
    mocks.acquire.mockResolvedValue({ ok: false, reason: 'busy' })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const result = await precomputeAllOrgs(dataSource(), {
      dryRun: false,
      trailingMonths: 1,
      backgroundLease: { holder: 'nightly', maxConcurrentHeavy: 1 },
    })
    expect(result.results[0]).toMatchObject({ hoursCells: 0, cohortMonths: 0, snapshotCells: 0 })
    expect(mocks.cohort).not.toHaveBeenCalled()
    expect(mocks.release).not.toHaveBeenCalled()
    log.mockRestore()
  })

  it('writes the snapshot after a guarded cohort run and releases the lease', async () => {
    const result = await precomputeAllOrgs(dataSource(), {
      dryRun: false,
      trailingMonths: 1,
      recomputeVisitDates: true,
      backgroundLease: { holder: 'nightly', maxConcurrentHeavy: 1 },
      cohortRequest: { actorUserId: 8, actingAsUserId: null },
    })
    expect(result.results[0]?.snapshotCells).toBe(4)
    expect(mocks.release).toHaveBeenCalledWith(expect.anything(), 4, 'nightly')
  })

  it('skips the snapshot when the guarded run skipped, and continues after a lost lease', async () => {
    mocks.cohort.mockResolvedValueOnce({
      outcome: 'skipped_lock_held',
      skipped: true,
      counts: { monthsVisited: 0, rowsDeleted: 0, rowsInserted: 0 },
      snapshotRows: 0,
    })
    const skipped = await precomputeAllOrgs(dataSource(), { dryRun: false, trailingMonths: 1 })
    expect(skipped.results[0]?.snapshotCells).toBe(0)
    expect(mocks.snapshot).not.toHaveBeenCalled()

    vi.useFakeTimers()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.renew.mockRejectedValueOnce(new LostOrgIngestLeaseError(4, 'nightly'))
    mocks.cohort.mockImplementationOnce(async (input: { throwIfLostLease?: () => void }) => {
      await vi.advanceTimersByTimeAsync(30_000)
      input.throwIfLostLease?.()
      return {
        outcome: 'completed',
        skipped: false,
        counts: { monthsVisited: 1, rowsDeleted: 0, rowsInserted: 0 },
      }
    })
    try {
      const lost = await precomputeAllOrgs(dataSource(), {
        dryRun: false,
        trailingMonths: 1,
        backgroundLease: { holder: 'nightly', maxConcurrentHeavy: 1 },
      })
      expect(lost.results[0]?.cohortMonths).toBe(0)
      expect(error).toHaveBeenCalledWith(expect.stringContaining('lost_lease'))
    } finally {
      error.mockRestore()
      vi.useRealTimers()
    }
  })

  it('fails closed and skips the snapshot unless the cohort run completed or skipped', async () => {
    const outcomes = [
      'handler_failed',
      'cohort_lock_lost',
      'completion_audit_failed',
      'lock_expired_before_start',
    ]
    for (const outcome of outcomes) {
      mocks.snapshot.mockClear()
      mocks.cohort.mockResolvedValueOnce({
        outcome,
        skipped: false,
        counts: { monthsVisited: 1, rowsDeleted: 0, rowsInserted: 0 },
      })
      await expect(
        precomputeAllOrgs(dataSource(), { dryRun: false, trailingMonths: 1 }),
      ).rejects.toThrow(outcome)
      expect(mocks.snapshot).not.toHaveBeenCalled()
    }
  })

  it('logs a renew failure that is not a lost lease and rethrows other errors', async () => {
    vi.useFakeTimers()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.renew.mockRejectedValue(new Error('renew down'))
    mocks.cohort.mockImplementation(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
      return {
        outcome: 'completed',
        skipped: false,
        counts: { monthsVisited: 1, rowsDeleted: 0, rowsInserted: 0 },
      }
    })
    try {
      await precomputeAllOrgs(dataSource(), {
        dryRun: false,
        trailingMonths: 1,
        backgroundLease: { holder: 'nightly', maxConcurrentHeavy: 1 },
      })
      expect(error).toHaveBeenCalledWith(expect.stringContaining('lease-renew-failed'))
    } finally {
      error.mockRestore()
      vi.useRealTimers()
    }

    mocks.materializeHours.mockRejectedValueOnce(new Error('hours down'))
    await expect(
      precomputeAllOrgs(dataSource(), {
        dryRun: false,
        trailingMonths: 1,
        backgroundLease: { holder: 'nightly', maxConcurrentHeavy: 1 },
      }),
    ).rejects.toThrow('hours down')
  })
})
