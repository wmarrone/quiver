import { describe, expect, it, vi } from 'vitest'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerCloseRateActuals } from '../vcpPlannerCloseRateActuals.js'
import { NEW_PATIENT_WINDOW_DAYS } from '@quiver/definitions'

function metricQuery(rows: unknown[]) {
  return vi.fn((sql: string, _params: unknown[] = []) => {
    if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
    return Promise.resolve(rows)
  })
}

describe('queryVcpPlannerCloseRateActuals', () => {
  it('returns null when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerCloseRateActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({ closeRateActual: null })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('computes close rate from new patients and HAID sales within 90 days', async () => {
    const dataSource = {
      query: metricQuery([{ newPatientCount: '10', closedCount: '4' }]),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerCloseRateActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ closeRateActual: 40 })
    expect(dataSource.query).toHaveBeenCalledTimes(2)
    const [reversalSql] = dataSource.query.mock.calls[1] as [string, unknown[]]
    expect(reversalSql).toContain('SELECT DISTINCT invoice.org_id AS orgId')
    const [, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    const orgIds = [10]
    expect(params).toEqual([
      orgIds,
      orgIds,
      window.startDateInclusive,
      window.endDateExclusive,
      NEW_PATIENT_WINDOW_DAYS,
      window.salesThroughDateExclusive,
    ])
  })

  it('returns null when there are no new patients in the window', async () => {
    const dataSource = {
      query: metricQuery([{ newPatientCount: '0', closedCount: '0' }]),
    }
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerCloseRateActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.closeRateActual).toBeNull()
  })

  it('binds locationIds with IN when filtering locations', async () => {
    const dataSource = {
      query: metricQuery([{ newPatientCount: '4', closedCount: '2' }]),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    await queryVcpPlannerCloseRateActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('location_id IN (?)')
    expect(params).toContainEqual([42, 43])
  })
})
