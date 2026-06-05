import { describe, expect, it } from 'vitest'
import {
  assignmentOverlapDaysInMonth,
  computeMonthlyHoursFromWeekly,
  inclusiveDaySpan,
  roundHours,
  sumHours,
} from '../rptProviderHoursService'

describe('computeMonthlyHoursFromWeekly', () => {
  it('prorates weekly hours by overlap days', () => {
    expect(computeMonthlyHoursFromWeekly(40, 7)).toBe(40)
    expect(computeMonthlyHoursFromWeekly(40, 14)).toBe(80)
    expect(computeMonthlyHoursFromWeekly(40, 31)).toBeCloseTo(177.142857, 5)
  })
})

describe('assignmentOverlapDaysInMonth', () => {
  it('counts partial month when assignment starts mid-month', () => {
    const days = assignmentOverlapDaysInMonth('2026-02-15', null, 2026, 1)
    expect(days).toBe(14)
  })

  it('returns zero when assignment ends before month starts', () => {
    const days = assignmentOverlapDaysInMonth('2026-01-01', '2026-01-31', 2026, 2)
    expect(days).toBe(0)
  })
})

describe('inclusiveDaySpan', () => {
  it('counts inclusive days', () => {
    const start = new Date('2026-01-01T00:00:00.000Z')
    const end = new Date('2026-01-07T00:00:00.000Z')
    expect(inclusiveDaySpan(start, end)).toBe(7)
  })
})

describe('sumHours', () => {
  it('sums monthly totals for planner card', () => {
    expect(sumHours([160, 320, 320])).toBe(800)
  })

  it('rounds to the nearest whole hour', () => {
    expect(roundHours(177.142857)).toBe(177)
    expect(roundHours(177.5)).toBe(178)
    expect(roundHours(10.4)).toBe(10)
  })
})
