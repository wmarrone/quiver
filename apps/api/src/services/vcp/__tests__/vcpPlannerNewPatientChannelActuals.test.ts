import { describe, expect, it, vi } from 'vitest'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import {
  queryClosersByLocationMonthly,
  queryVcpPlannerNewPatientChannelActuals,
} from '../vcpPlannerNewPatientChannelActuals.js'
import { NEW_PATIENT_WINDOW_DAYS } from '@quiver/definitions'

describe('queryVcpPlannerNewPatientChannelActuals', () => {
  it('returns nulls when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerNewPatientChannelActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({
      newPatientTpaCountActual: null,
      newPatientPrivateCountActual: null,
      bookedTpaSoldPrivateCountActual: null,
      bookedPrivateSoldTpaCountActual: null,
      bookedTpaClosedCountActual: null,
      closedCountActual: null,
      tpaCloseRateActual: null,
      newPatientChannelMonthlySeries: null,
    })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('splits new patients by booked channel and counts crossover', async () => {
    const dataSource = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '30',
              newPatientPrivateCount: '90',
              bookedTpaSoldPrivateCount: '2',
              bookedPrivateSoldTpaCount: '5',
              bookedTpaClosedCount: '15',
            },
          ])
        }
        return Promise.resolve([
          { year: 2025, month: 6, privateCount: '8', tpaCount: '2' },
          { year: 2026, month: 5, privateCount: '10', tpaCount: '4' },
        ])
      }),
    }
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerNewPatientChannelActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.newPatientTpaCountActual).toBe(30)
    expect(result.newPatientPrivateCountActual).toBe(90)
    expect(result.bookedTpaSoldPrivateCountActual).toBe(2)
    expect(result.bookedPrivateSoldTpaCountActual).toBe(5)
    expect(result.bookedTpaClosedCountActual).toBe(15)
    expect(result.tpaCloseRateActual).toBe(50)
    expect(result.newPatientChannelMonthlySeries).toHaveLength(12)
    expect(result.newPatientChannelMonthlySeries?.[0]).toEqual({
      periodStart: '2025-06-01',
      periodEnd: '2025-06-30',
      privateCount: 8,
      tpaCount: 2,
    })
    expect(result.newPatientChannelMonthlySeries?.[11]).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      privateCount: 10,
      tpaCount: 4,
    })
    expect(result.newPatientChannelMonthlySeries?.[1]).toEqual({
      periodStart: '2025-07-01',
      periodEnd: '2025-07-31',
      privateCount: 0,
      tpaCount: 0,
    })
    expect(dataSource.query).toHaveBeenCalledTimes(3)
    const [reversalSql] = dataSource.query.mock.calls[2] as [string, unknown[]]
    expect(reversalSql).toContain('SELECT DISTINCT invoice.org_id AS orgId')
    const [totalsSql, totalsParams] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(totalsSql).toContain('booked_channel')
    expect(totalsSql).toContain('appointment_type_id')
    expect(totalsSql).toContain("payer_channel = 'tpa'")
    expect(totalsSql).toContain('managed_care_plan')
    expect(totalsSql).toContain('bookedTpaClosedCount')

    const orgIds = [10]
    expect(totalsParams).toEqual([
      orgIds,
      orgIds,
      window.startDateInclusive,
      window.endDateExclusive,
      NEW_PATIENT_WINDOW_DAYS,
      window.salesThroughDateExclusive,
    ])

    const [monthSql, monthParams] = dataSource.query.mock.calls[1] as [string, unknown[]]
    expect(monthSql).toContain('GROUP BY YEAR')
    expect(monthSql).toContain('privateCount')
    expect(monthParams).toEqual([
      orgIds,
      orgIds,
      window.startDateInclusive,
      window.endDateExclusive,
    ])
  })

  it('returns zeros when the window has no new patients', async () => {
    const dataSource = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '0',
              newPatientPrivateCount: '0',
              bookedTpaSoldPrivateCount: '0',
              bookedPrivateSoldTpaCount: '0',
              bookedTpaClosedCount: '0',
            },
          ])
        }
        return Promise.resolve([])
      }),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerNewPatientChannelActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.newPatientTpaCountActual).toBe(0)
    expect(result.newPatientPrivateCountActual).toBe(0)
    expect(result.bookedTpaSoldPrivateCountActual).toBe(0)
    expect(result.bookedPrivateSoldTpaCountActual).toBe(0)
    expect(result.bookedTpaClosedCountActual).toBe(0)
    expect(result.tpaCloseRateActual).toBeNull()
    expect(result.newPatientChannelMonthlySeries).toHaveLength(3)
    expect(
      result.newPatientChannelMonthlySeries?.every((p) => p.privateCount === 0 && p.tpaCount === 0),
    ).toBe(true)
  })

  it('computes TPA fit rate from booked-TPA closers and nulls when no TPA opportunities', async () => {
    const withClosers = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '4',
              newPatientPrivateCount: '10',
              bookedTpaSoldPrivateCount: '1',
              bookedPrivateSoldTpaCount: '0',
              bookedTpaClosedCount: '2',
            },
          ])
        }
        return Promise.resolve([])
      }),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const closed = await queryVcpPlannerNewPatientChannelActuals(withClosers as never, {
      orgIds: [10],
      window,
    })
    expect(closed.bookedTpaClosedCountActual).toBe(2)
    expect(closed.tpaCloseRateActual).toBe(50)

    const noTpa = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '0',
              newPatientPrivateCount: '12',
              bookedTpaSoldPrivateCount: '0',
              bookedPrivateSoldTpaCount: '1',
              bookedTpaClosedCount: '0',
            },
          ])
        }
        return Promise.resolve([])
      }),
    }
    const privateOnly = await queryVcpPlannerNewPatientChannelActuals(noTpa as never, {
      orgIds: [10],
      window,
    })
    expect(privateOnly.newPatientTpaCountActual).toBe(0)
    expect(privateOnly.tpaCloseRateActual).toBeNull()
  })

  it('binds locationIds with IN when filtering locations', async () => {
    const dataSource = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '1',
              newPatientPrivateCount: '2',
              bookedTpaSoldPrivateCount: '0',
              bookedPrivateSoldTpaCount: '0',
              bookedTpaClosedCount: '0',
            },
          ])
        }
        return Promise.resolve([])
      }),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    await queryVcpPlannerNewPatientChannelActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    expect(dataSource.query).toHaveBeenCalledTimes(3)
    const [reversalSql] = dataSource.query.mock.calls[2] as [string, unknown[]]
    expect(reversalSql).toContain('SELECT DISTINCT invoice.org_id AS orgId')
    for (const call of dataSource.query.mock.calls.slice(0, 2)) {
      const [sql, params] = call as [string, unknown[]]
      expect(sql).toContain('fht.location_id IN (?)')
      expect(params).toContainEqual([42, 43])
    }
    const [totalsSql, totalsParams] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(totalsSql).toContain('newPatientTpaCount')
    expect(totalsParams.slice(-2)).toEqual([
      NEW_PATIENT_WINDOW_DAYS,
      window.salesThroughDateExclusive,
    ])
  })
})

describe('queryClosersByLocationMonthly', () => {
  it('returns no rows when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const rows = await queryClosersByLocationMonthly(dataSource as never, {
      orgIds: [],
      window,
    })
    expect(rows).toEqual([])
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('groups closers by first-test location and first-test month, not invoice units', async () => {
    const dataSource = {
      query: vi.fn((sql: string, _params: unknown[] = []) => {
        if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) return Promise.resolve([])
        return Promise.resolve([
          { locationId: 11, year: 2026, month: 6, privateClosedCount: '2', tpaClosedCount: '1' },
        ])
      }),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const rows = await queryClosersByLocationMonthly(dataSource as never, {
      orgIds: [10],
      window,
    })
    expect(rows).toEqual([
      { locationId: 11, year: 2026, month: 6, privateClosedCount: 2, tpaClosedCount: 1 },
    ])
    const [sql, binds] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('YEAR(cnp.first_test_date)')
    expect(sql).toContain('MONTH(cnp.first_test_date)')
    expect(sql).toContain('invoice.issued_at >= wnp.first_test_date')
    expect(sql).not.toContain('first_test_at')
    expect(sql).toContain('cnp.location_id')
    expect(sql).not.toContain('invoice.location_id')
    const orgIds = [10]
    expect(binds).toEqual([
      orgIds,
      orgIds,
      window.startDateInclusive,
      window.endDateExclusive,
      NEW_PATIENT_WINDOW_DAYS,
      window.salesThroughDateExclusive,
    ])
  })
})
