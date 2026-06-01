import { describe, expect, it } from 'vitest'

import { gainDb, reigDb, reigFromSplComponents } from '../remGainMath.js'

describe('remGainMath', () => {
  it('computes gain as output minus input', () => {
    expect(gainDb(54.4, 54.7)).toBeCloseTo(-0.3, 5)
    expect(gainDb(6.3, 0)).toBe(6.3)
  })

  it('computes REIG as REAG minus REUG', () => {
    expect(reigDb(6.3, -0.3)).toBeCloseTo(6.6, 5)
  })

  it('computes REIG from SPL components (Patient KB 1000 Hz right ear)', () => {
    // Brief example: REUG -0.3, REAG 6.3 → REIG 6.6
    const reig = reigFromSplComponents(54.7, 54.4, 65.0, 71.3)
    expect(reig).not.toBeNull()
    expect(reig!).toBeCloseTo(6.6, 1)
  })

  it('returns null when any component is missing', () => {
    expect(reigFromSplComponents(null, 54.4, 65.0, 71.3)).toBeNull()
    expect(reigFromSplComponents(54.7, null, 65.0, 71.3)).toBeNull()
    expect(reigFromSplComponents(54.7, 54.4, null, 71.3)).toBeNull()
    expect(reigFromSplComponents(54.7, 54.4, 65.0, null)).toBeNull()
  })
})
