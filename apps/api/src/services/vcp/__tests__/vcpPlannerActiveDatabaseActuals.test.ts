import { describe, expect, it } from 'vitest'
import { ACTIVE_DATABASE_VISIT_STATUSES } from '../vcpPlannerActiveDatabaseActuals'
import {
  activeDatabaseLookbackRange,
  eachMonthInWindow,
  trailingMonthWindow,
  utcMonthPeriodDates,
} from '../vcpTrailingWindow'

describe('vcpTrailingWindow month helpers', () => {
  it('lists three months for T3', () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    expect(eachMonthInWindow(window)).toEqual([
      { year: 2026, month: 2 },
      { year: 2026, month: 3 },
      { year: 2026, month: 4 },
    ])
  })

  it('lists twelve months for T12', () => {
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(eachMonthInWindow(window)).toHaveLength(12)
    expect(eachMonthInWindow(window)[0]).toEqual({ year: 2025, month: 5 })
    expect(eachMonthInWindow(window)[11]).toEqual({ year: 2026, month: 4 })
  })

  it('computes 18-month lookback ending in May 2026', () => {
    const { lookbackStart, lookbackEndExclusive } = activeDatabaseLookbackRange(2026, 4)
    expect(lookbackStart.toISOString()).toBe('2024-12-01T00:00:00.000Z')
    expect(lookbackEndExclusive.toISOString()).toBe('2026-06-01T00:00:00.000Z')
  })

  it('returns UTC month period dates', () => {
    expect(utcMonthPeriodDates(2026, 4)).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
    })
  })
})

describe('ACTIVE_DATABASE_VISIT_STATUSES', () => {
  it('includes completed, arrived, and ready only', () => {
    expect(ACTIVE_DATABASE_VISIT_STATUSES).toEqual(['completed', 'arrived', 'ready'])
  })
})
