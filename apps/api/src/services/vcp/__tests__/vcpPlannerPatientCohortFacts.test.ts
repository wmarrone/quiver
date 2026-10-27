import type { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCohortRecomputeClockForTests } from '../../rpt/cohortRecomputeClock'
import type { TrailingMonthWindow } from '../vcpTrailingWindow'
import {
  checkOrgCohortWatermarks,
  materializeOrgMonth,
  queryVcpPlannerPatientCohortFacts,
} from '../vcpPlannerPatientCohortFacts'

vi.mock('../vcpPatientCohortQueries', () => ({
  queryPatientCohortMembershipForMonth: vi.fn(),
  queryCohortCountsFromMembership: vi.fn(),
}))

import {
  queryCohortCountsFromMembership,
  queryPatientCohortMembershipForMonth,
} from '../vcpPatientCohortQueries'

const priorEnv = {
  flag: process.env.VCP_PLANNER_LAZY_MATERIALIZE,
  quiverEnv: process.env.QUIVER_ENV,
  envName: process.env.ENV_NAME,
}

function restoreEnv(): void {
  if (priorEnv.flag == null) delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
  else process.env.VCP_PLANNER_LAZY_MATERIALIZE = priorEnv.flag
  if (priorEnv.quiverEnv == null) delete process.env.QUIVER_ENV
  else process.env.QUIVER_ENV = priorEnv.quiverEnv
  if (priorEnv.envName == null) delete process.env.ENV_NAME
  else process.env.ENV_NAME = priorEnv.envName
}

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

const januaryWindow = window('2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z')

function dataSource(findImpl: () => Promise<unknown[]>): DataSource & {
  saved: unknown[]
  transaction: ReturnType<typeof vi.fn>
} {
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
  const transaction = vi.fn(async (fn: (m: typeof manager) => Promise<void>) => fn(manager))
  return {
    saved,
    transaction,
    getRepository: () => ({ find: vi.fn(findImpl) }),
  } as unknown as DataSource & { saved: unknown[]; transaction: ReturnType<typeof vi.fn> }
}

describe('patient cohort facts', () => {
  afterEach(() => {
    setCohortRecomputeClockForTests(null)
    restoreEnv()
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

  it('stays quiet when every cohort month has a watermark', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ds = dataSource(async () => [{ orgId: 4, year: 2026, month: 1 }])
    vi.mocked(queryCohortCountsFromMembership).mockResolvedValue({
      newPatientCount: 1,
      newPatientCohortMonthlySeries: [],
      repurchaseOppCount: 0,
      repurchaseCohortMonthlySeries: [],
    })
    const facts = await queryVcpPlannerPatientCohortFacts(ds, {
      orgIds: [4],
      window: januaryWindow,
      locationIds: [1],
    })
    await checkOrgCohortWatermarks(ds, [4], januaryWindow)
    expect(facts.newPatientCount).toBe(1)
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
    expect(ds.transaction).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('returns without a membership query when the window has no months', async () => {
    const ds = dataSource(async () => [])
    await checkOrgCohortWatermarks(
      ds,
      [],
      window('2026-03-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'empty', 'empty'),
    )
    await checkOrgCohortWatermarks(
      ds,
      [4],
      window('2026-03-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'none', 'none'),
    )
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
    expect(ds.transaction).not.toHaveBeenCalled()
  })

  it.each([
    { label: 'flag true', flag: 'true', quiverEnv: undefined },
    { label: 'flag unset in dev', flag: undefined, quiverEnv: 'dev' },
    { label: 'flag true in prod', flag: 'true', quiverEnv: 'prod' },
  ])('leaves a missing cohort month empty ($label)', async ({ flag, quiverEnv }) => {
    delete process.env.ENV_NAME
    if (flag == null) delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
    else process.env.VCP_PLANNER_LAZY_MATERIALIZE = flag
    if (quiverEnv == null) delete process.env.QUIVER_ENV
    else process.env.QUIVER_ENV = quiverEnv

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ds = dataSource(async () => [])
    await checkOrgCohortWatermarks(ds, [4], januaryWindow)
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
    expect(ds.transaction).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('missing cohort month'))
    warn.mockRestore()
  })

  it('rejects a month write that has no fence before any query or transaction', async () => {
    const ds = dataSource(async () => [])
    await expect(materializeOrgMonth(ds, 4, 2026, 1, {} as never)).rejects.toThrow(
      /requires a cohort fence/,
    )
    await expect(materializeOrgMonth(ds, 4, 2026, 1, undefined as never)).rejects.toThrow(
      /requires a cohort fence/,
    )
    expect(queryPatientCohortMembershipForMonth).not.toHaveBeenCalled()
    expect(ds.transaction).not.toHaveBeenCalled()
  })

  it('writes members and a new watermark, then updates an existing watermark', async () => {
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
      query: vi
        .fn()
        .mockResolvedValue([{ holder: 'holder', expiresAt: new Date('2099-01-01T00:00:00.000Z') }]),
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
    const second = await materializeOrgMonth(updating, 4, 2026, 2, { fence: { holder: 'holder' } })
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
