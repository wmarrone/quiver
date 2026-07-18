import { describe, expect, it, vi } from 'vitest'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerNewPatientChannelActuals } from '../vcpPlannerNewPatientChannelActuals.js'
import { NEW_PATIENT_TIME_ON_DAYS } from '../vcpVisitDuration.js'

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
      newPatientChannelMonthlySeries: null,
    })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('splits new patients by booked channel and counts crossover', async () => {
    const dataSource = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '30',
              newPatientPrivateCount: '90',
              bookedTpaSoldPrivateCount: '2',
              bookedPrivateSoldTpaCount: '5',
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
    expect(dataSource.query).toHaveBeenCalledTimes(2)
    const [totalsSql, totalsParams] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(totalsSql).toContain('booked_channel')
    expect(totalsSql).toContain('appointment_type_id')
    expect(totalsSql).toContain("payer_channel = 'tpa'")
    expect(totalsSql).toContain("line.type_code = 'HAID'")
    expect(totalsSql).toContain('managed_care_plan')

    const orgIds = [10]
    const keys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
    expect(totalsParams).toEqual([
      orgIds,
      keys,
      orgIds,
      window.startInclusive,
      window.endExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
    ])

    const [monthSql, monthParams] = dataSource.query.mock.calls[1] as [string, unknown[]]
    expect(monthSql).toContain('GROUP BY YEAR')
    expect(monthSql).toContain('privateCount')
    expect(monthParams).toEqual([orgIds, keys, orgIds, window.startInclusive, window.endExclusive])
  })

  it('returns zeros when the window has no new patients', async () => {
    const dataSource = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('newPatientTpaCount')) {
          return Promise.resolve([
            {
              newPatientTpaCount: '0',
              newPatientPrivateCount: '0',
              bookedTpaSoldPrivateCount: '0',
              bookedPrivateSoldTpaCount: '0',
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
    expect(result.newPatientChannelMonthlySeries).toHaveLength(3)
    expect(
      result.newPatientChannelMonthlySeries?.every((p) => p.privateCount === 0 && p.tpaCount === 0),
    ).toBe(true)
  })
})
