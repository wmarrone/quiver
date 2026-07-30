import { describe, expect, it } from 'vitest'
import { improvedLeverValue, isLeverImprovementNoop } from '../improvedLever.js'
import type { ArchimedesInputs } from '../levers.js'

const BASE: ArchimedesInputs = {
  availNew: 25,
  availableHours: 160,
  usedHours: 120,
  closeRate: 55,
  atp: 4800,
  repurchaseRate: 1.2,
  declineRate: 10,
  timeNewHelped: 180,
  timeNewNotHelped: 60,
  timeOnExisting: 45,
  activeDatabase: 1000,
  declineIsAnnual: true,
  tpaEnabled: true,
  tpaNew: 12,
  tpaCloseRate: 80,
  tpaFitFee: 650,
  tpaAddlRevenue: 150,
  tpaTimeHelped: 120,
}

describe('improvedLeverValue', () => {
  it('raises dir=+1 levers by tornadoPct%', () => {
    expect(improvedLeverValue(BASE, 'availNew', 10)).toBeCloseTo(27.5, 5)
    expect(improvedLeverValue(BASE, 'closeRate', 10)).toBeCloseTo(60.5, 5)
  })

  it('lowers dir=-1 levers by tornadoPct%', () => {
    expect(improvedLeverValue(BASE, 'timeNewHelped', 10)).toBeCloseTo(162, 5)
    expect(improvedLeverValue(BASE, 'declineRate', 20)).toBeCloseTo(8, 5)
  })

  it('clamps closeRate at 100', () => {
    const atCap = { ...BASE, closeRate: 95 }
    expect(improvedLeverValue(atCap, 'closeRate', 20)).toBe(100)
  })

  it('returns the input unchanged when already at the improvability bound', () => {
    const atMax = { ...BASE, closeRate: 100 }
    expect(improvedLeverValue(atMax, 'closeRate', 10)).toBe(100)
    expect(isLeverImprovementNoop(atMax, 'closeRate', 10)).toBe(true)

    const atZero = { ...BASE, availNew: 0 }
    expect(improvedLeverValue(atZero, 'availNew', 10)).toBe(0)
    expect(isLeverImprovementNoop(atZero, 'availNew', 10)).toBe(true)
  })

  it('isLeverImprovementNoop is false when the value can move', () => {
    expect(isLeverImprovementNoop(BASE, 'closeRate', 10)).toBe(false)
    expect(isLeverImprovementNoop(BASE, 'timeNewHelped', 10)).toBe(false)
  })
})
