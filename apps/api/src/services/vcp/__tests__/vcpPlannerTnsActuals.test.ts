import { describe, expect, it, vi } from 'vitest'
import { eachMonthInWindow, trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerTnsActuals } from '../vcpPlannerTnsActuals.js'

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

// The sale window itself is pinned on MySQL in tests/integration/vcp/planner-civil-date.test.ts.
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

  it('binds locationIds with IN when filtering locations', async () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue(materializedRowsForWindow([10], window)),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn((sql: string, _params: unknown[] = []) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        return Promise.resolve([{ tnsCount: '2' }])
      }),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const result = await queryVcpPlannerTnsActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    expect(result).toEqual({ patientTestedNotSoldCountActual: 2 })
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('location_id IN (?)')
    expect(params).toContainEqual([42, 43])
  })
})
