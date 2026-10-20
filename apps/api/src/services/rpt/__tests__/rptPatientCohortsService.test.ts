import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { DataSource } from 'typeorm'
import { compareCalendarMonths, createRptPatientCohortsService } from '../rptPatientCohortsService'

vi.mock('../../vcp/vcpPlannerPatientCohortFacts', () => ({
  materializeOrgMonth: vi.fn().mockResolvedValue({ rowsDeleted: 0, rowsInserted: 0 }),
}))

vi.mock('../../vcp/vcpHearingTestEvents', () => ({
  queryEarliestHearingTestAt: vi.fn(),
}))

import { LostOrgIngestLeaseError } from '../../cdr/orgIngestLease'
import { CohortFenceLostError } from '../cohortRecomputeLock'
import { materializeOrgMonth } from '../../vcp/vcpPlannerPatientCohortFacts'
import { queryEarliestHearingTestAt } from '../../vcp/vcpHearingTestEvents'
import { CohortMonthsStoppedError } from '../rptPatientCohortsService'

function createMockDataSource(queryImpl: (...args: unknown[]) => Promise<unknown>): DataSource {
  return {
    query: vi.fn(queryImpl),
  } as unknown as DataSource
}

describe('compareCalendarMonths', () => {
  it('orders months chronologically', () => {
    expect(compareCalendarMonths({ year: 2025, month: 1 }, { year: 2025, month: 2 })).toBeLessThan(
      0,
    )
    expect(
      compareCalendarMonths({ year: 2026, month: 1 }, { year: 2025, month: 12 }),
    ).toBeGreaterThan(0)
    expect(compareCalendarMonths({ year: 2025, month: 6 }, { year: 2025, month: 6 })).toBe(0)
  })
})

describe('RptPatientCohortsService.resolveOrgCohortRebuildRange', () => {
  beforeEach(() => {
    vi.mocked(queryEarliestHearingTestAt).mockReset()
  })

  it('returns earliest hearing-test month through current UTC month', async () => {
    vi.mocked(queryEarliestHearingTestAt).mockResolvedValue(new Date('2019-03-15T12:00:00.000Z'))
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))

    const response = await service.resolveOrgCohortRebuildRange(
      7,
      new Date('2026-06-29T00:00:00.000Z'),
    )

    expect(response).toEqual({
      from: '2019-03',
      to: '2026-06',
      earliestDataMonth: '2019-03',
    })
  })

  it('falls back to current month when no hearing-test data exists', async () => {
    vi.mocked(queryEarliestHearingTestAt).mockResolvedValue(null)
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))

    const response = await service.resolveOrgCohortRebuildRange(
      7,
      new Date('2026-06-29T00:00:00.000Z'),
    )

    expect(response).toEqual({
      from: '2026-06',
      to: '2026-06',
      earliestDataMonth: null,
    })
  })
})

describe('RptPatientCohortsService.resolveRecomputeMonths', () => {
  beforeEach(() => {
    vi.mocked(queryEarliestHearingTestAt).mockReset()
  })

  it('defaults missing bounds to earliest data and current month', async () => {
    vi.mocked(queryEarliestHearingTestAt).mockResolvedValue(new Date('2020-01-10T00:00:00.000Z'))
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))

    const resolved = await service.resolveRecomputeMonths(
      7,
      {},
      new Date('2026-06-29T00:00:00.000Z'),
    )

    expect(resolved).toEqual({ from: { year: 2020, month: 1 }, to: { year: 2026, month: 6 } })
  })
})

describe('RptPatientCohortsService.recomputeOrgMonths', () => {
  beforeEach(() => {
    vi.mocked(materializeOrgMonth).mockClear()
  })

  it('materializes each month in the inclusive range', async () => {
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))

    await service.recomputeOrgMonths(42, { year: 2025, month: 11 }, { year: 2026, month: 2 })

    expect(materializeOrgMonth).toHaveBeenCalledTimes(4)
    expect(materializeOrgMonth).toHaveBeenNthCalledWith(1, expect.anything(), 42, 2025, 11)
    expect(materializeOrgMonth).toHaveBeenLastCalledWith(expect.anything(), 42, 2026, 2)
  })

  it('stops before the next month when the lease is lost', async () => {
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))
    const stop = vi.fn(() => {
      if (stop.mock.calls.length > 1) throw new Error('lost')
    })

    await expect(
      service.recomputeOrgMonths(
        42,
        { year: 2025, month: 11 },
        { year: 2026, month: 2 },
        {
          throwIfLostLease: stop,
        },
      ),
    ).rejects.toThrow('lost')

    expect(materializeOrgMonth).toHaveBeenCalledTimes(1)
    expect(materializeOrgMonth).toHaveBeenCalledWith(expect.anything(), 42, 2025, 11, {
      throwIfLostLease: stop,
    })
  })

  it('materializes each requested month when ensure is called directly', async () => {
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))
    await service.ensureOrgMonths(7, [
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    ])
    expect(materializeOrgMonth).toHaveBeenCalledTimes(2)
    expect(materializeOrgMonth).toHaveBeenNthCalledWith(1, expect.anything(), 7, 2026, 1)
  })

  it('passes only the fence when the walk has no lease callback', async () => {
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))
    await service.recomputeOrgMonths(
      7,
      { year: 2026, month: 3 },
      { year: 2026, month: 3 },
      {
        fence: { holder: 'holder-a' },
      },
    )
    expect(materializeOrgMonth).toHaveBeenCalledWith(expect.anything(), 7, 2026, 3, {
      fence: { holder: 'holder-a' },
    })
  })

  it('wraps a lost ingest lease and a lost cohort fence with the months already written', async () => {
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))
    vi.mocked(materializeOrgMonth).mockRejectedValueOnce(new LostOrgIngestLeaseError(7, 'holder'))
    await expect(
      service.recomputeOrgMonths(7, { year: 2026, month: 4 }, { year: 2026, month: 4 }),
    ).rejects.toBeInstanceOf(CohortMonthsStoppedError)

    vi.mocked(materializeOrgMonth).mockRejectedValueOnce(new CohortFenceLostError())
    await expect(
      service.recomputeOrgMonths(
        7,
        { year: 2026, month: 5 },
        { year: 2026, month: 5 },
        {
          fence: { holder: 'holder-b' },
        },
      ),
    ).rejects.toMatchObject({ lease: null })
  })
})

describe('RptPatientCohortsService.listOrgMonthStatus', () => {
  it('merges watermarks, counts, and fills unmaterialized months with zeros', async () => {
    const dataSource = createMockDataSource(async (sql: unknown) => {
      const query = String(sql)
      if (query.includes('rpt_org_monthly_cohort_materialized')) {
        return [{ year: 2026, month: 1, computedAt: new Date('2026-02-01T12:00:00.000Z') }]
      }
      if (query.includes('rpt_org_monthly_cohort_member')) {
        return [
          { year: 2026, month: 1, cohortType: 'new_patient', count: 3 },
          { year: 2026, month: 1, cohortType: 'repurchase', count: 1 },
        ]
      }
      return []
    })

    const service = createRptPatientCohortsService(dataSource)
    const response = await service.listOrgMonthStatus(
      7,
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    )

    expect(response.from).toBe('2026-01')
    expect(response.to).toBe('2026-02')
    expect(response.months).toEqual([
      {
        year: 2026,
        month: 1,
        computedAt: '2026-02-01T12:00:00.000Z',
        newPatientCount: 3,
        repurchaseCount: 1,
      },
      {
        year: 2026,
        month: 2,
        computedAt: null,
        newPatientCount: 0,
        repurchaseCount: 0,
      },
    ])
  })

  it('returns empty months when range is invalid for enumeration', async () => {
    const service = createRptPatientCohortsService(createMockDataSource(async () => []))
    const response = await service.listOrgMonthStatus(
      7,
      { year: 2026, month: 3 },
      { year: 2026, month: 2 },
    )

    expect(response.months).toEqual([])
  })
})
