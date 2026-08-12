import { describe, expect, it, vi } from 'vitest'
import { eachMonthInWindow, trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerRepurchaseRateActuals } from '../vcpPlannerRepurchaseRateActuals.js'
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

describe('queryVcpPlannerRepurchaseRateActuals', () => {
  it('returns null when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerRepurchaseRateActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({ repurchaseRateActual: null })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('computes repurchase rate from cohort opps and HAID sales within 90 days', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ repurchaseOppCount: '8', repurchasedCount: '2' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const result = await queryVcpPlannerRepurchaseRateActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ repurchaseRateActual: 25 })
    expect(dataSource.query).toHaveBeenCalledTimes(1)
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('window_repurchase_opps')
    expect(sql).toContain("cohort_type = 'repurchase'")
    expect(sql).toContain("line.type_code = 'HAID'")
    expect(params[params.length - 1]).toBe(NEW_PATIENT_TIME_ON_DAYS)
  })

  it('returns null when there are no repurchase opportunities in the window', async () => {
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10, 11], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ repurchaseOppCount: '0', repurchasedCount: '0' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const result = await queryVcpPlannerRepurchaseRateActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.repurchaseRateActual).toBeNull()
  })

  it('binds locationIds with IN when filtering locations', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ repurchaseOppCount: '4', repurchasedCount: '1' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    await queryVcpPlannerRepurchaseRateActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('location_id IN (?)')
    expect(params[params.length - 2]).toEqual([42, 43])
    expect(params[params.length - 1]).toBe(NEW_PATIENT_TIME_ON_DAYS)
  })
})
