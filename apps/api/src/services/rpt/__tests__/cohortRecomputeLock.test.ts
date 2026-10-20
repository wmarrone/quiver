import { QueryFailedError, type DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCohortRecomputeClockForTests } from '../cohortRecomputeClock'
import {
  acquireCohortRecomputeLock,
  assertCohortFence,
  CohortFenceLostError,
  lockHeldBy,
  readCohortRecomputeLock,
  renewCohortRecomputeLock,
} from '../cohortRecomputeLock'

afterEach(() => {
  setCohortRecomputeClockForTests(null)
})

function db(query: (...args: unknown[]) => Promise<unknown>): DataSource {
  return { query: vi.fn(query) } as unknown as DataSource
}

describe('cohort recompute lock', () => {
  it('uses the database clock when no test clock is set', async () => {
    const dataSource = db(async (sql) => {
      expect(String(sql)).toContain('NOW(3)')
      expect(String(sql)).toContain('DATE_ADD')
      return { affectedRows: 1 }
    })
    await expect(acquireCohortRecomputeLock(dataSource, 4, 'holder')).resolves.toBe(true)
  })

  it('rejects a TTL that is not a whole number of minutes on the database clock', async () => {
    const dataSource = db(async () => ({ affectedRows: 1 }))
    await expect(acquireCohortRecomputeLock(dataSource, 4, 'holder', 1500)).rejects.toThrow(
      /whole number of minutes/,
    )
  })

  it('takes over an expired row after a duplicate insert', async () => {
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    const dataSource = db(async (sql) => {
      if (String(sql).includes('INSERT')) {
        const driver = Object.assign(new Error('dup'), { errno: 1062 })
        throw new QueryFailedError('insert', [], driver)
      }
      return [{ affectedRows: 1 }]
    })
    await expect(acquireCohortRecomputeLock(dataSource, 4, 'next')).resolves.toBe(true)
  })

  it('rethrows a duplicate-shaped error that is not a QueryFailedError', async () => {
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    const dataSource = db(async (sql) => {
      if (String(sql).includes('INSERT')) {
        throw { code: 'ER_DUP_ENTRY', driverError: { errno: 1062 } }
      }
      return { affectedRows: 0 }
    })
    await expect(acquireCohortRecomputeLock(dataSource, 4, 'next')).rejects.toMatchObject({
      code: 'ER_DUP_ENTRY',
    })
  })

  it('rethrows an insert error that is not a duplicate key', async () => {
    const dataSource = db(async () => {
      throw new Error('down')
    })
    await expect(acquireCohortRecomputeLock(dataSource, 4, 'holder')).rejects.toThrow('down')
  })

  it('reads a string expiry and reports whether this holder still owns it', async () => {
    const dataSource = db(async () => [{ holder: 'holder', expiresAt: '2026-06-01T12:05:00.000Z' }])
    const row = await readCohortRecomputeLock(dataSource, 4)
    expect(lockHeldBy(row, 'holder', new Date('2026-06-01T12:04:00.000Z'))).toBe(true)
    expect(lockHeldBy(row, 'other', new Date('2026-06-01T12:04:00.000Z'))).toBe(false)
    expect(lockHeldBy(null, 'holder', new Date())).toBe(false)
    expect(lockHeldBy(row, 'holder', new Date('2026-06-01T12:05:00.000Z'))).toBe(false)
    const empty = db(async () => [])
    expect(await readCohortRecomputeLock(empty, 4)).toBeNull()
  })

  it('renews only when the packet reports one row', async () => {
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    const renewed = db(async () => [{ affectedRows: 1 }])
    await expect(renewCohortRecomputeLock(renewed, 4, 'holder')).resolves.toBe(true)
    const missed = db(async () => null)
    await expect(renewCohortRecomputeLock(missed, 4, 'holder')).resolves.toBe(false)
  })

  it('aborts the fence when the row is missing, replaced, or expired', async () => {
    const query = vi.fn()
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:10:00.000Z'))
    query.mockResolvedValueOnce([])
    await expect(assertCohortFence(query, 4, 'holder')).rejects.toBeInstanceOf(CohortFenceLostError)
    query.mockResolvedValueOnce([{ holder: 'other', expiresAt: '2026-06-01T12:20:00.000Z' }])
    await expect(assertCohortFence(query, 4, 'holder')).rejects.toBeInstanceOf(CohortFenceLostError)
    query.mockResolvedValueOnce([{ holder: 'holder', expiresAt: '2026-06-01T12:00:00.000Z' }])
    await expect(assertCohortFence(query, 4, 'holder')).rejects.toBeInstanceOf(CohortFenceLostError)
  })

  it('compares the database clock when the test clock is unset', async () => {
    const query = vi.fn()
    query.mockResolvedValueOnce([
      { holder: 'holder', expiresAt: '2026-06-01 12:00:00.000', dbNow: '2026-06-01 12:05:00.000' },
    ])
    await expect(assertCohortFence(query, 4, 'holder')).rejects.toBeInstanceOf(CohortFenceLostError)
    query.mockResolvedValueOnce([
      {
        holder: 'holder',
        expiresAt: new Date('2026-06-01T12:10:00.000Z'),
        dbNow: new Date('2026-06-01T12:00:00.000Z'),
      },
    ])
    await expect(assertCohortFence(query, 4, 'holder')).resolves.toBeUndefined()
    query.mockResolvedValueOnce([
      { holder: 'holder', expiresAt: new Date('2026-06-01T12:10:00.000Z') },
    ])
    await expect(assertCohortFence(query, 4, 'holder')).rejects.toBeInstanceOf(CohortFenceLostError)
  })
})
