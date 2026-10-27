import { describe, expect, it } from 'vitest'
import { applyMonthlyCloserReversals } from '../vcpPlannerNewPatientChannelActuals'

describe('applyMonthlyCloserReversals', () => {
  it('subtracts a reversal in its return month and booked channel', () => {
    const rows = applyMonthlyCloserReversals(
      [{ locationId: 4, year: 2026, month: 3, privateClosedCount: 2, tpaClosedCount: 5 }],
      [
        {
          locationId: 4,
          returnYear: 2026,
          returnMonth: 3,
          bookedChannel: 'tpa',
          count: 1,
        },
      ],
    )
    expect(rows).toEqual([
      { locationId: 4, year: 2026, month: 3, privateClosedCount: 2, tpaClosedCount: 4 },
    ])
  })

  it('keeps a return month that has reversals and no closes, as a negative count', () => {
    const rows = applyMonthlyCloserReversals(
      [],
      [
        {
          locationId: 4,
          returnYear: 2026,
          returnMonth: 4,
          bookedChannel: 'private',
          count: 2,
        },
      ],
    )
    expect(rows).toEqual([
      { locationId: 4, year: 2026, month: 4, privateClosedCount: -2, tpaClosedCount: 0 },
    ])
  })
})
