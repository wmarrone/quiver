import { describe, expect, it } from 'vitest'
import {
  monthlyUtilizationPercent,
  toProviderHoursTrendChartData,
} from '../vcpProviderHoursTrendData'

describe('monthlyUtilizationPercent', () => {
  it('rounds used ÷ available to a whole percent', () => {
    expect(monthlyUtilizationPercent(160, 120)).toBe(75)
  })

  it('returns null when available hours are zero or non-finite', () => {
    expect(monthlyUtilizationPercent(0, 10)).toBeNull()
    expect(monthlyUtilizationPercent(Number.NaN, 10)).toBeNull()
  })
})

describe('toProviderHoursTrendChartData', () => {
  it('adds utilization tooltip extras when used hours are present', () => {
    const points = toProviderHoursTrendChartData(
      [
        { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 140 },
        { periodStart: '2026-06-01', periodEnd: '2026-06-30', hours: 0 },
      ],
      [
        { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 105 },
        { periodStart: '2026-06-01', periodEnd: '2026-06-30', hours: 0 },
      ],
    )

    expect(points[0]).toMatchObject({
      value: 140,
      secondaryValue: 105,
      tooltipExtras: [{ label: 'Utilization', value: '75%' }],
    })
    expect(points[1]?.tooltipExtras).toEqual([{ label: 'Utilization', value: '—' }])
  })

  it('omits used hours and utilization when used series is missing', () => {
    const points = toProviderHoursTrendChartData([
      { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 140 },
    ])
    expect(points[0]).toMatchObject({
      value: 140,
      secondaryValue: null,
      tooltipExtras: undefined,
    })
  })
})
