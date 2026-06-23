import { describe, expect, it, vi } from 'vitest'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerRepurchaseRateActuals } from '../vcpPlannerRepurchaseRateActuals.js'
import { NEW_PATIENT_TIME_ON_DAYS } from '../vcpVisitDuration.js'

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
    const cohortMaterializedRepo = {
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ repurchaseOppCount: '8', repurchasedCount: '2' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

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
    const cohortMaterializedRepo = {
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ repurchaseOppCount: '0', repurchasedCount: '0' }]),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerRepurchaseRateActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.repurchaseRateActual).toBeNull()
  })
})
