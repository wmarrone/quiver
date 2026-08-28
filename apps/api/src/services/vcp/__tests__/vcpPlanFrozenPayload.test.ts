import { describe, expect, it } from 'vitest'
import type { VcpPlanFrozenMonthPayload } from '../../../entities/VcpPlanFrozenMonth'

describe('VcpPlanFrozenMonth payload', () => {
  it('has no patient-level fields', () => {
    const payload: VcpPlanFrozenMonthPayload = {
      drivers: { availNew: 12 },
      engine: {
        revenue: 1000,
        revPriv: 1000,
        revTpa: 0,
        haidPriv: 2,
        haidTpa: 0,
        newBuyers: 2,
        buyersPriv: 2,
        fitsTpa: 0,
        hoursAvailable: 160,
      },
      outputs: {
        revenuePriv: 1000,
        revenueTpa: 0,
        unitsPriv: 2,
        unitsTpa: 0,
        newBuyersPriv: 2,
        newBuyersTpa: 0,
        hoursAvailable: 160,
      },
    }
    const keys = Object.keys(payload)
    expect(keys).toEqual(expect.arrayContaining(['drivers', 'engine', 'outputs']))
    expect(keys.every((k) => ['drivers', 'engine', 'outputs', 'baseline', 'groupSlug'].includes(k))).toBe(
      true,
    )
    const blob = JSON.stringify(payload)
    expect(blob).not.toMatch(/patient/i)
    expect(blob).not.toMatch(/ssn/i)
    expect(blob).not.toMatch(/email/i)
  })
})
