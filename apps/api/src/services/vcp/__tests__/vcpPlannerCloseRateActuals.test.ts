import { describe, expect, it, vi } from 'vitest'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerCloseRateActuals } from '../vcpPlannerCloseRateActuals.js'
import { NEW_PATIENT_TIME_ON_DAYS } from '../vcpVisitDuration.js'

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
      query: vi.fn().mockResolvedValue([{ newPatientCount: '10', closedCount: '4' }]),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerCloseRateActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ closeRateActual: 40 })
    expect(dataSource.query).toHaveBeenCalledTimes(1)
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('first_hearing_test')
    expect(sql).toContain('window_new_patients')
    expect(sql).toContain("line.type_code = 'HAID'")

    const orgIds = [10]
    const keys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
    expect(params).toEqual([
      orgIds,
      keys,
      orgIds,
      window.startDateInclusive,
      window.endDateExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
    ])
  })

  it('returns null when there are no new patients in the window', async () => {
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ newPatientCount: '0', closedCount: '0' }]),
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
      query: vi.fn().mockResolvedValue([{ newPatientCount: '4', closedCount: '2' }]),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    await queryVcpPlannerCloseRateActuals(dataSource as never, {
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
