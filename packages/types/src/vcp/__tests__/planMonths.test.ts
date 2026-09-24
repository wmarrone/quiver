import { describe, expect, it } from 'vitest'
import {
  addPlanMonths,
  clampViewMonths,
  currentPlanMonth,
  derivePlanEndDate,
  formatPlanMonthLabel,
  lastCompletedPlanMonth,
  monthKey,
  parseMonthKey,
  planMonthFromStartDate,
  planMonthsFromStart,
} from '../planMonths.js'

describe('VcpPlanMonth helpers', () => {
  it('round-trips YYYY-MM keys and first-of-month start dates', () => {
    expect(monthKey({ year: 2027, month: 3 })).toBe('2027-03')
    expect(parseMonthKey('2027-03')).toEqual({ year: 2027, month: 3 })
    expect(planMonthFromStartDate('2027-03-01')).toEqual({ year: 2027, month: 3 })
    expect(planMonthFromStartDate('2027-03-15')).toBeNull()
    expect(parseMonthKey('2027-13')).toBeNull()
  })

  it('derives the last day of the horizon month', () => {
    expect(derivePlanEndDate('2027-03-01', 12)).toBe('2028-02-29')
    expect(derivePlanEndDate('2027-03-01', 36)).toBe('2030-02-28')
  })

  it('walks named months Mar 2027–Feb 2028 for a 12-month horizon', () => {
    const months = planMonthsFromStart({ year: 2027, month: 3 }, 12)
    expect(months[0]).toEqual({ year: 2027, month: 3 })
    expect(months[11]).toEqual({ year: 2028, month: 2 })
    expect(formatPlanMonthLabel(months[0]!)).toBe('Mar 2027')
    expect(addPlanMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 })
  })

  it('keeps August open at 7:01pm Chicago on Aug 31', () => {
    const asOf = new Date('2026-09-01T00:01:00.000Z')
    expect(currentPlanMonth(asOf)).toEqual({ year: 2026, month: 8 })
    expect(lastCompletedPlanMonth(asOf)).toEqual({ year: 2026, month: 7 })
  })

  it('clamps a view override to the stored horizon', () => {
    expect(clampViewMonths(36, 12)).toBe(12)
    expect(clampViewMonths(36, 60)).toBe(36)
    expect(clampViewMonths(36)).toBe(36)
  })
})
