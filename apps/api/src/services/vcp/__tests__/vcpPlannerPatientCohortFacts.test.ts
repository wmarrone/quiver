import type { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isVcpPlannerLazyMaterialize } from '../../../config/env'
import { setCohortRecomputeClockForTests } from '../../rpt/cohortRecomputeClock'
import type { TrailingMonthWindow } from '../vcpTrailingWindow'
import {
  ensureOrgCohortMonths,
  materializeOrgMonth,
  queryVcpPlannerPatientCohortFacts,
} from '../vcpPlannerPatientCohortFacts'

vi.mock('../vcpPatientCohortQueries', () => ({
  queryPatientCohortMembershipForMonth: vi.fn(),
  queryCohortCountsFromMembership: vi.fn(),
}))

vi.mock('../../../config/env', () => ({
  isVcpPlannerLazyMaterialize: vi.fn(() => true),
}))

import {
  queryCohortCountsFromMembership,
  queryPatientCohortMembershipForMonth,
} from '../vcpPatientCohortQueries'

function window(
  start: string,
  end: string,
  periodStart = '2026-01',
  periodEnd = '2026-01',
): TrailingMonthWindow {
  return {
    startInclusive: new Date(start),
    endInclusive: new Date(end),
    endExclusive: new Date(end),
    startDateInclusive: '2026-01-01',
    endDateExclusive: '2026-02-01',
    periodStart,
    periodEnd,
    salesThroughDateExclusive: '2026-02-01',
  }
}

function dataSource(findImpl: () => Promise<unknown[]>): DataSource & { saved: unknown[] } {
  const saved: unknown[] = []
  const manager = {
    query: vi
      .fn()
      .mockResolvedValue([{ holder: 'holder', expiresAt: new Date('2099-01-01T00:00:00.000Z') }]),
    count: vi.fn().mockResolvedValue(2),
    delete: vi.fn().mockResolvedValue(undefined),
    save: vi.fn(async (rows: unknown) => {
      saved.push(rows)
      return rows
    }),
    getRepository: () => ({
      findOne: vi.fn().mockResolvedValue(null),
      create: (row: unknown) => row,
      save: vi.fn(async (row: unknown) => {
        saved.push(row)
        return row
      }),
    }),
  }
  return {
    saved,
    getRepository: () => ({ find: vi.fn(findImpl) }),
    transaction: async (fn: (m: typeof manager) => Promise<void>) => fn(manager),
  } as unknown as DataSource & { saved: unknown[] }
}

describe('patient cohort facts', () => {
  afterEach(() => {
    setCohortRecomputeClockForTests(null)
    vi.clearAllMocks()
  })

  it('returns empty facts when no org is in scope', async () => {
    const facts = await queryVcpPlannerPatientCohortFacts({} as DataSource, {
      orgIds: [],
      window: window('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
    })
    expect(facts.newPatientCount).toBeNull()
    expect(queryCohortCountsFromMembership).not.toHaveBeenCalled()
  })

  it('shares one in-flight ensure and skips months that already exist', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const ds = dataSource(() =>
      gate.then(() => [
        { orgId: 4, year: 2026, month: 1 },
        { orgId: 4, year: 2025, month: 6 },
      ]),
    )
    vi.mocked(queryCohortCountsFromMembership).mockResolvedValue({
      newPatientCount: 1,
      newPatientCohortMonthlySeries: [],
      repurchaseOppCount: 0,
      repurchaseCohortMonthlySeries: [],
    })
    const one = queryVcpPlannerPatientCohortFacts(ds, {
      orgIds: [4],
      window: window('2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z'),
      locationIds: [1],
    })
    const two = ensureOrgCohortMonths(
      ds,
      4,
      window('2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z'),
    )
    release()
    const facts = await one
    await two
    expect(facts.newPatientCount).toBe(1)
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
  })

  it('returns without writing when the window has no months', async () => {
    const ds = dataSource(async () => [])
    await ensureOrgCohortMonths(
      ds,
      [],
      window('2026-03-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'empty', 'empty'),
    )
    await ensureOrgCohortMonths(
      ds,
      [4],
      window('2026-03-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'none', 'none'),
    )
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
  })

  it('skips missing months when lazy fill is off', async () => {
    vi.mocked(isVcpPlannerLazyMaterialize).mockReturnValue(false)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ds = dataSource(async () => [])
    await ensureOrgCohortMonths(
      ds,
      [4],
      window('2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z', 'off', 'off'),
    )
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('lazy materialize off'))
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('writes members and a new watermark, then updates an existing watermark', async () => {
    vi.mocked(isVcpPlannerLazyMaterialize).mockReturnValue(true)
    vi.mocked(queryPatientCohortMembershipForMonth).mockResolvedValue({
      newPatientMembers: [{ patientId: 1, testDate: '2026-01-02', locationId: 3 }],
      repurchaseMembers: [{ patientId: 2, testDate: '2026-01-04', locationId: 3 }],
    })
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    const ds = dataSource(async () => [])
    const stop = vi.fn()
    const first = await materializeOrgMonth(ds, 4, 2026, 1, {
      throwIfLostLease: stop,
      fence: { holder: 'holder' },
    })
    expect(first).toEqual({ rowsDeleted: 2, rowsInserted: 2 })
    expect(stop).toHaveBeenCalledOnce()

    const existing = { computedAt: new Date('2020-01-01T00:00:00.000Z') }
    const manager = {
      query: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      delete: vi.fn(),
      save: vi.fn(),
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue(existing),
        save: vi.fn(async (row: unknown) => row),
        create: (row: unknown) => row,
      }),
    }
    const updating = {
      transaction: async (fn: (m: typeof manager) => Promise<void>) => fn(manager),
    } as unknown as DataSource
    vi.mocked(queryPatientCohortMembershipForMonth).mockResolvedValue({
      newPatientMembers: [],
      repurchaseMembers: [],
    })
    const second = await materializeOrgMonth(updating, 4, 2026, 2)
    expect(second.rowsInserted).toBe(0)
    expect(existing.computedAt).toBeInstanceOf(Date)
  })

  it('does not write the month when the fence loses the holder', async () => {
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
    vi.mocked(queryPatientCohortMembershipForMonth).mockResolvedValue({
      newPatientMembers: [],
      repurchaseMembers: [],
    })
    const save = vi.fn()
    const ds = {
      transaction: async (fn: (manager: object) => Promise<void>) =>
        fn({
          query: vi.fn().mockResolvedValue([]),
          count: vi.fn(),
          delete: vi.fn(),
          save,
          getRepository: () => ({ findOne: vi.fn(), save, create: (row: unknown) => row }),
        }),
    } as unknown as DataSource
    await expect(
      materializeOrgMonth(ds, 4, 2026, 1, { fence: { holder: 'holder' } }),
    ).rejects.toThrow(/fence failed/)
    expect(save).not.toHaveBeenCalled()
  })
})
