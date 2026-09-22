import { describe, expect, it } from 'vitest'
import { withRunningTotal } from '@/lib/financial/kpiDailySeries'

describe('withRunningTotal', () => {
  it('accumulates signed daily cents including a negative refund day', () => {
    const series = withRunningTotal([
      { date: '2026-09-01', cents: '5000' },
      { date: '2026-09-02', cents: '-1200' },
      { date: '2026-09-03', cents: '800' },
    ])
    expect(series.map((p) => p.runningCents)).toEqual([5000, 3800, 4600])
    expect(series[1]?.dayCents).toBe(-1200)
  })
})
