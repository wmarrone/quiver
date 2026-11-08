import { DEFINITION_VERSION } from '@quiver/definitions'
import type { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LostOrgIngestLeaseError } from '../../cdr/orgIngestLease'
import {
  COHORT_RECOMPUTE_RUNNING_TTL_MS,
  setCohortRecomputeClockForTests,
  setCohortRenewSchedulerForTests,
} from '../cohortRecomputeClock'
import { CohortMonthsStoppedError } from '../rptPatientCohortsService'
import type * as CohortRecomputeLockModule from '../cohortRecomputeLock'
import type * as RptPatientCohortsServiceModule from '../rptPatientCohortsService'
import { runGuardedCohortRecompute } from '../runGuardedCohortRecompute'

const mocks = vi.hoisted(() => ({
  acquire: vi.fn(),
  renew: vi.fn(),
  release: vi.fn(),
  completion: vi.fn(),
  intent: vi.fn(),
  skip: vi.fn(),
  recompute: vi.fn(),
  snapshot: vi.fn(),
  history: vi.fn(),
}))

vi.mock('../cohortRecomputeLock', async () => {
  const actual = await vi.importActual<typeof CohortRecomputeLockModule>('../cohortRecomputeLock')
  return {
    ...actual,
    acquireCohortRecomputeLock: mocks.acquire,
    renewCohortRecomputeLock: mocks.renew,
    releaseCohortRecomputeLock: mocks.release,
  }
})

vi.mock('../cohortRecomputeAudit', () => ({
  writeCohortCompletionIfAbsent: mocks.completion,
  writeCohortIntentJob: mocks.intent,
  writeCohortSkip: mocks.skip,
}))

vi.mock('../../vcp/vcpPlannerMetricSnapshot', () => ({
  writeOrgPlannerMetricSnapshot: mocks.snapshot,
}))

vi.mock('../../kpiHistory/writeMonthlyKpiHistory', () => ({
  writeMonthlyKpiHistory: mocks.history,
}))

vi.mock('../rptPatientCohortsService', async () => {
  const actual = await vi.importActual<typeof RptPatientCohortsServiceModule>(
    '../rptPatientCohortsService',
  )
  return {
    ...actual,
    createRptPatientCohortsService: () => ({ recomputeOrgMonths: mocks.recompute }),
  }
})

const dataSource = {} as DataSource
const counts = { monthsVisited: 1, rowsDeleted: 0, rowsInserted: 0 }

function input(overrides: Record<string, unknown> = {}) {
  return {
    dataSource,
    orgId: 4,
    from: '2026-01',
    to: '2026-01',
    holder: 'holder-1',
    runSlug: 'runslugrunslugrunslug1',
    identity: {
      actorUserId: 8,
      actorOrgId: 1,
      effectiveOrgId: 4,
      actingAsUserId: null,
    },
    oldVersion: DEFINITION_VERSION,
    newVersion: DEFINITION_VERSION,
    environment: 'test',
    commitSha: null,
    writeIntent: false,
    ...overrides,
  }
}

describe('runGuardedCohortRecompute', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.acquire.mockResolvedValue(true)
    mocks.renew.mockResolvedValue(true)
    mocks.release.mockResolvedValue(undefined)
    mocks.completion.mockResolvedValue(true)
    mocks.intent.mockResolvedValue(undefined)
    mocks.skip.mockResolvedValue(undefined)
    mocks.recompute.mockResolvedValue(counts)
    mocks.snapshot.mockResolvedValue(2)
    mocks.history.mockResolvedValue(0)
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    setCohortRenewSchedulerForTests(() => () => {})
  })

  afterEach(() => {
    setCohortRecomputeClockForTests(null)
    setCohortRenewSchedulerForTests(null)
  })

  it('returns malformed without taking a lock when the month strings are not months', async () => {
    const result = await runGuardedCohortRecompute(input({ from: 'nope', to: '2026-01' }))
    expect(result.outcome).toBe('malformed_payload')
    expect(mocks.acquire).not.toHaveBeenCalled()
    expect(mocks.release).not.toHaveBeenCalled()
  })

  it('writes a skip and does not release a lock it never acquired', async () => {
    mocks.acquire.mockResolvedValue(false)
    const result = await runGuardedCohortRecompute(input({ holder: undefined, writeIntent: true }))
    expect(result).toMatchObject({ outcome: 'skipped_lock_held', skipped: true })
    expect(mocks.skip).toHaveBeenCalledOnce()
    expect(mocks.intent).not.toHaveBeenCalled()
    expect(mocks.release).not.toHaveBeenCalled()
  })

  it('writes the job intent and a succeeded completion when this call acquired the lock', async () => {
    const result = await runGuardedCohortRecompute(
      input({
        holder: undefined,
        writeIntent: true,
        identity: {
          actorUserId: null,
          actorOrgId: 1,
          effectiveOrgId: 4,
          actingAsUserId: null,
          systemActor: 'vcp-nightly:test',
        },
      }),
    )
    expect(result.outcome).toBe('completed')
    expect(mocks.intent).toHaveBeenCalledOnce()
    expect(mocks.completion).toHaveBeenCalledOnce()
    expect(mocks.release).toHaveBeenCalledOnce()
    expect(mocks.acquire).toHaveBeenCalledWith(
      dataSource,
      4,
      expect.any(String),
      COHORT_RECOMPUTE_RUNNING_TTL_MS,
    )
  })

  it('leaves the lock for the work queue to release after the row is finished', async () => {
    const result = await runGuardedCohortRecompute(input({ deferRelease: true }))
    expect(result.outcome).toBe('completed')
    expect(mocks.release).not.toHaveBeenCalled()
  })

  it('fails the run when the worker version differs and the completion insert does not land', async () => {
    mocks.completion.mockRejectedValue(new Error('audit down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await runGuardedCohortRecompute(input({ newVersion: 99 }))
    expect(result.outcome).toBe('completion_audit_failed')
    expect(mocks.recompute).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('records cohort_lock_lost when the first renew does not extend the holder', async () => {
    mocks.renew.mockResolvedValue(false)
    const result = await runGuardedCohortRecompute(input())
    expect(result.outcome).toBe('lock_expired_before_start')
    expect(mocks.release).toHaveBeenCalledOnce()
  })

  it('rethrows a lost ingest lease after a failed completion', async () => {
    mocks.recompute.mockRejectedValue(
      new CohortMonthsStoppedError(counts, new LostOrgIngestLeaseError(4, 'lease')),
    )
    await expect(runGuardedCohortRecompute(input())).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    expect(mocks.completion).toHaveBeenCalledOnce()
  })

  it('rethrows a lost ingest lease from the snapshot write after a failed completion', async () => {
    mocks.snapshot.mockRejectedValue(new LostOrgIngestLeaseError(4, 'lease'))
    await expect(runGuardedCohortRecompute(input())).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    expect(mocks.completion).toHaveBeenCalledOnce()
    expect(mocks.completion).toHaveBeenCalledWith(
      expect.anything(),
      4,
      expect.anything(),
      expect.objectContaining({ outcome: 'failed', reason: 'lost_lease' }),
    )
  })

  it('passes the ingest lease check into the snapshot write', async () => {
    mocks.snapshot.mockImplementation(async (_ds, _org, _at, cb: (() => void) | undefined) => {
      cb?.()
      return 0
    })
    await expect(
      runGuardedCohortRecompute(
        input({
          throwIfLostLease: () => {
            throw new LostOrgIngestLeaseError(4, 'lease')
          },
        }),
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
  })

  it('records handler_failed when the month walk throws', async () => {
    mocks.recompute.mockRejectedValue(new Error('sql'))
    const result = await runGuardedCohortRecompute(input())
    expect(result.outcome).toBe('handler_failed')
    expect(mocks.release).toHaveBeenCalledOnce()
  })

  it('marks the hold lost when a renew throws after the last success is stale', async () => {
    let now = new Date('2026-06-01T12:00:00.000Z')
    setCohortRecomputeClockForTests(() => now)
    let tick: (() => void) | null = null
    setCohortRenewSchedulerForTests((fn) => {
      tick = () => fn()
      return () => {}
    })
    mocks.renew.mockImplementation(async () => {
      if (tick != null && now.getTime() > new Date('2026-06-01T12:00:00.000Z').getTime()) {
        throw new Error('renew down')
      }
      return true
    })
    mocks.recompute.mockImplementation(async () => {
      now = new Date(now.getTime() + 5 * 60 * 1000)
      tick?.()
      await vi.waitFor(() => expect(mocks.renew.mock.calls.length).toBeGreaterThan(1))
      return counts
    })
    const result = await runGuardedCohortRecompute(input())
    expect(result.outcome).toBe('completed')
  })

  it('reports version_changed and cohort_lock_lost when the completion insert lands', async () => {
    const version = await runGuardedCohortRecompute(input({ newVersion: 99 }))
    expect(version.outcome).toBe('version_changed')

    mocks.recompute.mockRejectedValue(new CohortMonthsStoppedError(counts, null))
    const lost = await runGuardedCohortRecompute(input())
    expect(lost.outcome).toBe('cohort_lock_lost')
  })

  it('reports completion_audit_failed when the lock is already expired and the completion throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.renew.mockResolvedValue(false)
    mocks.completion.mockRejectedValue(new Error('audit down'))
    const expired = await runGuardedCohortRecompute(input())
    expect(expired.outcome).toBe('completion_audit_failed')

    mocks.renew.mockResolvedValue(true)
    mocks.recompute.mockRejectedValue(new Error('sql'))
    const failed = await runGuardedCohortRecompute(input())
    expect(failed.outcome).toBe('completion_audit_failed')
    error.mockRestore()
  })

  it('marks the holder lost when a scheduled renew returns false', async () => {
    let tick: (() => void) | null = null
    setCohortRenewSchedulerForTests((fn) => {
      tick = () => fn()
      return () => {}
    })
    mocks.renew.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    mocks.recompute.mockImplementation(async () => {
      tick?.()
      await vi.waitFor(() => expect(mocks.renew).toHaveBeenCalledTimes(2))
      return counts
    })
    const result = await runGuardedCohortRecompute(input())
    expect(result.outcome).toBe('completed')
  })

  it('returns completion_audit_failed when both completion inserts throw', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.completion.mockRejectedValue('down')
    const result = await runGuardedCohortRecompute(input())
    expect(result.outcome).toBe('completion_audit_failed')
    expect(error).toHaveBeenCalledWith(expect.stringContaining('completion-audit-failed'))
    error.mockRestore()
  })
})
