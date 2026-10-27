import { QueryFailedError } from 'typeorm'
import { DEFINITION_VERSION } from '@quiver/definitions'
import type { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { setCohortRecomputeClockForTests } from '../cohortRecomputeClock'
import {
  CohortRecomputeConflictError,
  CohortRecomputeRangeError,
  startCohortRecompute,
} from '../startCohortRecompute'

const mocks = vi.hoisted(() => ({
  acquire: vi.fn(),
  release: vi.fn(),
  completion: vi.fn(),
  failPending: vi.fn(),
  insert: vi.fn(),
  resolve: vi.fn(),
}))

vi.mock('../cohortRecomputeLock', () => ({
  acquireCohortRecomputeLock: mocks.acquire,
  releaseCohortRecomputeLock: mocks.release,
}))

vi.mock('../cohortRecomputeAudit', () => ({
  writeCohortCompletionIfAbsent: mocks.completion,
}))

vi.mock('../../workQueue/scheduledWorkQueue', () => ({
  failPendingCohortRecompute: mocks.failPending,
  insertCohortRecomputeWork: mocks.insert,
}))

vi.mock('../rptPatientCohortsService', () => ({
  createRptPatientCohortsService: () => ({
    resolveRecomputeMonths: mocks.resolve,
  }),
  compareCalendarMonths: (
    left: { year: number; month: number },
    right: { year: number; month: number },
  ) => left.year * 12 + left.month - (right.year * 12 + right.month),
}))

const principal = testPrincipal({ userId: 8, orgId: 4, effectiveOrgId: 4, homeOrgId: 1 })
const dataSource = {
  query: vi.fn().mockResolvedValue([{ n: 0, nulls: 0, minVersion: null }]),
} as unknown as DataSource
const writeIntent = vi.fn()

describe('startCohortRecompute', () => {
  afterEach(() => {
    setCohortRecomputeClockForTests(null)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    mocks.acquire.mockResolvedValue(true)
    mocks.release.mockResolvedValue(undefined)
    writeIntent.mockResolvedValue(undefined)
    mocks.completion.mockResolvedValue(true)
    mocks.failPending.mockResolvedValue(null)
    mocks.insert.mockResolvedValue(undefined)
    mocks.resolve.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 1 },
    })
  })

  it('rejects a month that is not a month before the lock', async () => {
    await expect(
      startCohortRecompute(dataSource, principal, { from: '2026-13' }, writeIntent),
    ).rejects.toBeInstanceOf(CohortRecomputeRangeError)
    expect(mocks.acquire).not.toHaveBeenCalled()
  })

  it('rejects a reversed window before the lock', async () => {
    mocks.resolve.mockResolvedValue({
      from: { year: 2026, month: 5 },
      to: { year: 2026, month: 1 },
    })
    await expect(
      startCohortRecompute(dataSource, principal, {}, writeIntent),
    ).rejects.toBeInstanceOf(CohortRecomputeRangeError)
    expect(mocks.acquire).not.toHaveBeenCalled()
  })

  it('conflicts before the intent when the lock is already held', async () => {
    mocks.acquire.mockResolvedValue(false)
    await expect(
      startCohortRecompute(dataSource, principal, { from: '2026-01', to: '2026-01' }, writeIntent),
    ).rejects.toBeInstanceOf(CohortRecomputeConflictError)
    expect(writeIntent).not.toHaveBeenCalled()
  })

  it('writes one failed completion for a replaced pending row whose run slug matches', async () => {
    mocks.failPending.mockResolvedValue({
      slug: 'oldslugoldslugoldslug1',
      payload: {
        lockHolder: 'old',
        from: '2026-01',
        to: '2026-01',
        actorUserId: 8,
        actorOrgId: 1,
        effectiveOrgId: 4,
        actingAsUserId: null,
        oldVersion: DEFINITION_VERSION,
        newVersion: DEFINITION_VERSION,
        environment: 'test',
        commitSha: null,
        runSlug: 'oldslugoldslugoldslug1',
      },
    })
    mocks.resolve.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 2 },
    })
    const accepted = await startCohortRecompute(
      dataSource,
      principal,
      { from: '2026-01', to: '2026-02' },
      writeIntent,
    )
    expect(accepted.slug).toHaveLength(24)
    expect(mocks.completion).toHaveBeenCalledOnce()
  })

  it('skips the old completion when the replaced payload does not match the slug', async () => {
    mocks.failPending.mockResolvedValue({
      slug: 'oldslugoldslugoldslug1',
      payload: { runSlug: 'other' },
    })
    await startCohortRecompute(
      dataSource,
      principal,
      { from: '2026-01', to: '2026-01' },
      writeIntent,
    )
    expect(mocks.completion).not.toHaveBeenCalled()
  })

  it('releases the lock and conflicts when the insert is a duplicate pending row', async () => {
    const driver = Object.assign(new Error('dup'), { errno: 1062 })
    mocks.insert.mockRejectedValue(new QueryFailedError('insert', [], driver))
    await expect(
      startCohortRecompute(dataSource, principal, { from: '2026-01', to: '2026-01' }, writeIntent),
    ).rejects.toBeInstanceOf(CohortRecomputeConflictError)
    expect(mocks.release).toHaveBeenCalledOnce()
    expect(mocks.completion).toHaveBeenCalledWith(
      dataSource,
      4,
      expect.anything(),
      expect.objectContaining({ reason: 'duplicate_pending' }),
    )
  })

  it('releases the lock when the intent writer throws', async () => {
    writeIntent.mockRejectedValue(new Error('audit down'))
    await expect(
      startCohortRecompute(dataSource, principal, { from: '2026-01', to: '2026-01' }, writeIntent),
    ).rejects.toThrow('audit down')
    expect(mocks.release).toHaveBeenCalledOnce()
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.completion).not.toHaveBeenCalled()
  })

  it('releases the lock, logs a failed completion audit, and rethrows other insert errors', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.insert.mockRejectedValue(new Error('insert down'))
    mocks.completion.mockRejectedValueOnce(new Error('audit down'))
    await expect(
      startCohortRecompute(dataSource, principal, { from: '2026-01', to: '2026-01' }, writeIntent),
    ).rejects.toThrow('insert down')
    expect(mocks.release).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('completion-audit-failed'))
    error.mockRestore()
  })
})
