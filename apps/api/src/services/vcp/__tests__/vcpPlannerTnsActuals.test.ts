import { describe, expect, it, vi } from 'vitest'
import { eachMonthInWindow, trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerTnsActuals } from '../vcpPlannerTnsActuals.js'
import { TNS_SALE_FOLLOW_UP_MONTHS } from '../vcpVisitDuration.js'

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

describe('queryVcpPlannerTnsActuals', () => {
  it('returns null when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerTnsActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({ patientTestedNotSoldCountActual: null })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('counts opportunities with no HAID sale within one calendar month', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ tnsCount: '5' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const result = await queryVcpPlannerTnsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ patientTestedNotSoldCountActual: 5 })
    expect(dataSource.query).toHaveBeenCalledTimes(1)
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('window_opps')
    expect(sql).toContain('rpt_org_monthly_cohort_member')
    expect(sql).toContain("line.type_code = 'HAID'")
    expect(sql).toContain('INTERVAL ? MONTH')
    expect(params[params.length - 1]).toBe(TNS_SALE_FOLLOW_UP_MONTHS)
  })

  it('returns zero when all opportunities sold within one calendar month', async () => {
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10, 11], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ tnsCount: '0' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const result = await queryVcpPlannerTnsActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.patientTestedNotSoldCountActual).toBe(0)
  })

  it('binds locationIds with IN when filtering locations', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ tnsCount: '2' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    await queryVcpPlannerTnsActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('location_id IN (?)')
    expect(params[params.length - 2]).toEqual([42, 43])
    expect(params[params.length - 1]).toBe(TNS_SALE_FOLLOW_UP_MONTHS)
  })
})
