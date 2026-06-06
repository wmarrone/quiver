import { describe, expect, it } from 'vitest'
import {
  isMonthCellEditable,
  monthlyHoursQueryRange,
  yearsForLocationOpening,
} from '@/components/reporting/reportingHoursGridUtils'

describe('reportingHoursGridUtils', () => {
  const asOf = new Date('2026-06-04T12:00:00.000Z')

  it('builds query range from effective opening year through current year', () => {
    expect(monthlyHoursQueryRange('2024-09-01', asOf)).toEqual({
      from: '2024-01',
      to: '2026-12',
    })
  })

  it('falls back to current year when opening is unknown', () => {
    expect(monthlyHoursQueryRange(null, asOf)).toEqual({
      from: '2026-01',
      to: '2026-12',
    })
  })

  it('lists years from current year back to opening year', () => {
    expect(yearsForLocationOpening('2024-09-01', asOf)).toEqual([2026, 2025, 2024])
  })

  it('disables months before opening and after current month', () => {
    expect(isMonthCellEditable('2024-09-01', 2024, 8, asOf)).toBe(false)
    expect(isMonthCellEditable('2024-09-01', 2024, 9, asOf)).toBe(true)
    expect(isMonthCellEditable('2024-09-01', 2026, 6, asOf)).toBe(true)
    expect(isMonthCellEditable('2024-09-01', 2026, 7, asOf)).toBe(false)
  })
})
