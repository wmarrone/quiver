import { describe, expect, it, vi } from 'vitest'
import {
  queryActiveDatabaseDeclineMonthlySeries,
  queryDeclineLocationMonthSeries,
} from '../vcpPlannerActiveDatabaseDeclineActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryDeclineLocationMonthSeries', () => {
  it('scopes the fell-out query on the outer FROM alias, not a CTE name', async () => {
    const query = vi.fn(async (_sql: string, _binds: unknown[]) => [] as unknown[])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    await queryDeclineLocationMonthSeries({ query } as never, {
      orgIds: [10],
      window,
      locationIds: [77],
    })

    const call = query.mock.calls.find(([sql]) => sql.includes('WITH transitions'))
    expect(call).toBeDefined()
    const [sql, binds] = call!

    // Everything from the outer FROM onward can only reference `pa` and `t`;
    // MySQL raises 1054 if it names the `prior_ranked` CTE instead.
    const outerQuery = sql.slice(sql.indexOf('FROM prior_active pa'))
    expect(outerQuery).toContain('pa.location_id IN (?)')
    expect(outerQuery).not.toContain('prior_ranked')
    expect(binds.at(-1)).toEqual([77])

    // The prior-active leg has to carry the same scope or the denominator is
    // the whole practice while the numerator is one location.
    const priorCall = query.mock.calls.find(([s]) => s.includes('WITH snapshots'))
    expect(priorCall).toBeDefined()
    expect(priorCall![1].at(-1)).toEqual([77])
  })

  it('binds a multi-location operating-unit set with IN on both legs', async () => {
    const query = vi.fn(async (_sql: string, _binds: unknown[]) => [] as unknown[])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    await queryDeclineLocationMonthSeries({ query } as never, {
      orgIds: [10],
      window,
      locationIds: [77, 88],
    })

    const fellOut = query.mock.calls.find(([sql]) => sql.includes('WITH transitions'))
    expect(fellOut).toBeDefined()
    expect(fellOut![0]).toContain('pa.location_id IN (?)')
    expect(fellOut![1].at(-1)).toEqual([77, 88])

    const prior = query.mock.calls.find(([s]) => s.includes('WITH snapshots'))
    expect(prior).toBeDefined()
    expect(prior![1].at(-1)).toEqual([77, 88])
  })
})

describe('queryActiveDatabaseDeclineMonthlySeries', () => {
  it('aggregates set-based fell-out + prior-active location rows for T3', async () => {
    // One set-based fell-out query, plus one set-based prior-active series query
    // over the shifted (prior-month) window. Prior months for T3 (Mar/Apr/May,
    // 0-based 2/3/4) are Feb/Mar/Apr (0-based 1/2/3), each mapped to the month
    // that follows it.
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('WITH transitions')) {
        return [
          { year: 2026, month: 2, locationId: 1, fellOutCount: 10 },
          { year: 2026, month: 3, locationId: 1, fellOutCount: 8 },
          { year: 2026, month: 4, locationId: 1, fellOutCount: 5 },
        ]
      }
      if (sql.includes('WITH snapshots')) {
        return [
          { year: 2026, month: 1, locationId: 1, count: '1000' },
          { year: 2026, month: 2, locationId: 1, count: '990' },
          { year: 2026, month: 3, locationId: 1, count: '950' },
        ]
      }
      return []
    })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = { query }

    const series = await queryActiveDatabaseDeclineMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series).toHaveLength(3)
    expect(series[0]?.fellOutCount).toBe(10)
    expect(series[0]?.priorActiveCount).toBe(1000)
    expect(series[0]?.declineRatePercent).toBe(1)
    expect(series[1]?.declineRatePercent).toBe(0.8)
    expect(series[2]?.declineRatePercent).toBe(0.5)
    expect(query).toHaveBeenCalled()
  })
})
