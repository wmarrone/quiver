import { describe, expect, it, vi } from 'vitest'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { eachMonthInWindow, trailingMonthWindow } from '../vcpTrailingWindow.js'
import {
  queryOpportunisticTestingCountsByLocation,
  queryVcpPlannerOpportunisticTestingActuals,
} from '../vcpPlannerOpportunisticTestingActuals.js'
import { NEW_PATIENT_TIME_ON_DAYS } from '../vcpVisitDuration.js'

function materializedRowsForWindow(
  orgIds: number[],
  window: ReturnType<typeof trailingMonthWindow>,
) {
  return orgIds.flatMap((orgId) =>
    eachMonthInWindow(window).map(({ year, month }) => ({
      orgId,
      year,
      month: month + 1,
    })),
  )
}

function mockDataSourceWithCohort(
  window: ReturnType<typeof trailingMonthWindow>,
  orgIds: number[],
  queryResult: unknown[],
) {
  const cohortMaterializedRepo = {
    find: vi.fn().mockResolvedValue(materializedRowsForWindow(orgIds, window)),
    findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
  }
  return {
    query: vi.fn().mockResolvedValue(queryResult),
    getRepository: vi.fn(() => cohortMaterializedRepo),
  }
}

describe('queryVcpPlannerOpportunisticTestingActuals', () => {
  it('returns nulls when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerOpportunisticTestingActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({
      opportunisticOppCountActual: null,
      opportunisticOppClosedCountActual: null,
    })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('counts opportunistic opps and 90-day HAID closes from hearing-test events', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = mockDataSourceWithCohort(
      window,
      [10],
      [{ opportunisticOppCount: '7', opportunisticOppClosedCount: '3' }],
    )

    const result = await queryVcpPlannerOpportunisticTestingActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({
      opportunisticOppCountActual: 7,
      opportunisticOppClosedCountActual: 3,
    })
    expect(dataSource.query).toHaveBeenCalledTimes(1)
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('hearing_test_events')
    expect(sql).toContain('ranked_monthly_tests')
    expect(sql).toContain('rpt_org_monthly_cohort_member')
    expect(sql).toContain('cdr_appointment_type')
    expect(sql).toContain('quiver_appointment_type_key NOT IN (?)')
    expect(sql).toContain("line.type_code = 'HAID'")
    expect(sql).toContain('INTERVAL ? DAY')
    expect(sql).not.toContain('visit_anchor_at =')

    const orgIds = [10]
    const keys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
    const monthParams = eachMonthInWindow(window).flatMap(({ year, month }) => [year, month + 1])
    expect(params).toEqual([
      orgIds,
      keys,
      orgIds,
      window.startDateInclusive,
      window.endDateExclusive,
      orgIds,
      ...monthParams,
      keys,
      NEW_PATIENT_TIME_ON_DAYS,
    ])
  })

  it('returns zeros when the window has no opportunistic opportunities', async () => {
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = mockDataSourceWithCohort(
      window,
      [10, 11],
      [{ opportunisticOppCount: '0', opportunisticOppClosedCount: '0' }],
    )

    const result = await queryVcpPlannerOpportunisticTestingActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result).toEqual({
      opportunisticOppCountActual: 0,
      opportunisticOppClosedCountActual: 0,
    })
  })

  it('binds locationIds when filtering a single location', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = mockDataSourceWithCohort(
      window,
      [10],
      [{ opportunisticOppCount: '2', opportunisticOppClosedCount: '1' }],
    )

    await queryVcpPlannerOpportunisticTestingActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42],
    })

    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('emt.location_id IN (?)')
    expect(params[params.length - 2]).toEqual([42])
    expect(params[params.length - 1]).toBe(NEW_PATIENT_TIME_ON_DAYS)
  })

  it('binds a multi-location operating-unit set with IN', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = mockDataSourceWithCohort(
      window,
      [10],
      [{ opportunisticOppCount: '5', opportunisticOppClosedCount: '2' }],
    )

    await queryVcpPlannerOpportunisticTestingActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('emt.location_id IN (?)')
    expect(params[params.length - 2]).toEqual([42, 43])
    expect(params[params.length - 1]).toBe(NEW_PATIENT_TIME_ON_DAYS)
  })
})

describe('queryOpportunisticTestingCountsByLocation', () => {
  it('returns empty array when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryOpportunisticTestingCountsByLocation(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual([])
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('attributes counts to earliest-event location including unattributed sentinel', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = mockDataSourceWithCohort(
      window,
      [10],
      [
        { locationId: 5, opportunisticCount: '4', opportunisticClosedCount: '1' },
        { locationId: 0, opportunisticCount: '2', opportunisticClosedCount: '0' },
      ],
    )

    const result = await queryOpportunisticTestingCountsByLocation(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual([
      { locationId: 5, opportunisticCount: 4, opportunisticClosedCount: 1 },
      { locationId: 0, opportunisticCount: 2, opportunisticClosedCount: 0 },
    ])
    const [sql] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('GROUP BY wo.location_id')
    expect(sql).toContain('COALESCE(location_id, 0)')
  })
})
