import { QueryFailedError } from 'typeorm'
import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { AuditUnavailableError } from '../../audit/requireAuditLog'
import { CohortRecomputeConflictError, startCohortRecompute } from '../startCohortRecompute'

const mocks = vi.hoisted(() => ({
  acquire: vi.fn(),
  release: vi.fn(),
  intent: vi.fn(),
  completion: vi.fn(),
  failPending: vi.fn(),
  insert: vi.fn(),
}))

vi.mock('../cohortRecomputeLock', () => ({
  acquireCohortRecomputeLock: mocks.acquire,
  releaseCohortRecomputeLock: mocks.release,
}))

vi.mock('../cohortRecomputeAudit', () => ({
  writeCohortIntentHttp: mocks.intent,
  writeCohortCompletionIfAbsent: mocks.completion,
}))

vi.mock('../../workQueue/scheduledWorkQueue', () => ({
  failPendingCohortRecompute: mocks.failPending,
  insertCohortRecomputeWork: mocks.insert,
}))

const principal = testPrincipal({ userId: 8, orgId: 4, effectiveOrgId: 4, homeOrgId: 1 })
const req = { audit: { log: vi.fn() } } as unknown as Request
const dataSource = {} as DataSource

describe('startCohortRecompute', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.acquire.mockResolvedValue(true)
    mocks.release.mockResolvedValue(undefined)
    mocks.intent.mockResolvedValue(undefined)
    mocks.completion.mockResolvedValue(true)
    mocks.failPending.mockResolvedValue(null)
    mocks.insert.mockResolvedValue(undefined)
  })

  it('does not acquire the lock when the audit hook is missing', async () => {
    await expect(
      startCohortRecompute(
        dataSource,
        {} as Request,
        principal,
        { year: 2026, month: 1 },
        { year: 2026, month: 1 },
      ),
    ).rejects.toBeInstanceOf(AuditUnavailableError)
    expect(mocks.acquire).not.toHaveBeenCalled()
    expect(mocks.release).not.toHaveBeenCalled()

    await expect(
      startCohortRecompute(
        dataSource,
        { audit: {} } as Request,
        principal,
        { year: 2026, month: 1 },
        { year: 2026, month: 1 },
      ),
    ).rejects.toBeInstanceOf(AuditUnavailableError)
    expect(mocks.acquire).not.toHaveBeenCalled()
  })

  it('conflicts before the intent when the lock is already held', async () => {
    mocks.acquire.mockResolvedValue(false)
    await expect(
      startCohortRecompute(
        dataSource,
        req,
        principal,
        { year: 2026, month: 1 },
        { year: 2026, month: 1 },
      ),
    ).rejects.toBeInstanceOf(CohortRecomputeConflictError)
    expect(mocks.intent).not.toHaveBeenCalled()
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
        oldVersion: 1,
        newVersion: 1,
        environment: 'test',
        commitSha: null,
        runSlug: 'oldslugoldslugoldslug1',
      },
    })
    const accepted = await startCohortRecompute(
      dataSource,
      req,
      principal,
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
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
      req,
      principal,
      { year: 2026, month: 1 },
      { year: 2026, month: 1 },
    )
    expect(mocks.completion).not.toHaveBeenCalled()
  })

  it('releases the lock and conflicts when the insert is a duplicate pending row', async () => {
    const driver = Object.assign(new Error('dup'), { errno: 1062 })
    mocks.insert.mockRejectedValue(new QueryFailedError('insert', [], driver))
    await expect(
      startCohortRecompute(
        dataSource,
        req,
        principal,
        { year: 2026, month: 1 },
        { year: 2026, month: 1 },
      ),
    ).rejects.toBeInstanceOf(CohortRecomputeConflictError)
    expect(mocks.release).toHaveBeenCalledOnce()
    expect(mocks.completion).toHaveBeenCalledWith(
      dataSource,
      4,
      expect.anything(),
      expect.objectContaining({ reason: 'duplicate_pending' }),
    )
  })

  it('releases the lock, logs a failed completion audit, and rethrows other insert errors', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.insert.mockRejectedValue(new Error('insert down'))
    mocks.completion.mockRejectedValueOnce(new Error('audit down'))
    await expect(
      startCohortRecompute(
        dataSource,
        req,
        principal,
        { year: 2026, month: 1 },
        { year: 2026, month: 1 },
      ),
    ).rejects.toThrow('insert down')
    expect(mocks.release).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('completion-audit-failed'))
    error.mockRestore()
  })
})
