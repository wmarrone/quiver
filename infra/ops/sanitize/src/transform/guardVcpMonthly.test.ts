import { describe, expect, it } from 'vitest'
import { guardVcpMonthly } from './guardVcpMonthly.js'

describe('vcp_monthly_override_map (Appendix A.6)', () => {
  it('keeps month keys, numeric or boolean drivers, and the closed output keys', () => {
    expect(
      guardVcpMonthly({
        '2026-01': {
          drivers: { x: 1.5, y: true, z: 's' },
          outputs: { revenuePriv: 10, other: 3 },
        },
        bad: {},
      }),
    ).toEqual({
      '2026-01': { drivers: { x: 1.5, y: true }, outputs: { revenuePriv: 10 } },
    })
  })

  it('removes scalar months, string outputs, and values that are not numbers or null', () => {
    expect(guardVcpMonthly({ '2026-01': 5, '2026-1': { drivers: { x: 1 } } })).toEqual({})
    expect(
      guardVcpMonthly({
        '2026-02': { drivers: 'x', outputs: { hoursAvailable: null, unitsPriv: true } },
      }),
    ).toEqual({
      '2026-02': { outputs: { hoursAvailable: null } },
    })
    expect(
      guardVcpMonthly({
        '2026-03': { drivers: { off: false, missing: Number.NaN }, outputs: { revenueTpa: 0 } },
      }),
    ).toEqual({ '2026-03': { drivers: { off: false }, outputs: { revenueTpa: 0 } } })
    expect(
      guardVcpMonthly({ '2026-04': { note: 1 }, '2026-05': { outputs: null, drivers: [] } }),
    ).toEqual({
      '2026-04': {},
      '2026-05': {},
    })
    expect(guardVcpMonthly(null)).toBeNull()
    expect(guardVcpMonthly([])).toBeNull()
  })
})
