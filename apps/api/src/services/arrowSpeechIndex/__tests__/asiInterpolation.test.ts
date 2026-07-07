import { describe, expect, it } from 'vitest'
import { resolveLevelAtFrequency } from '../asiInterpolation'

describe('asiInterpolation', () => {
  it('returns measured for exact frequency match', () => {
    const result = resolveLevelAtFrequency(
      [
        { frequencyHz: 2000, levelDb: 50 },
        { frequencyHz: 3000, levelDb: 55 },
        { frequencyHz: 6000, levelDb: 65 },
      ],
      2000,
    )
    expect(result.source).toBe('measured')
    expect(result.valueDb).toBe(50)
  })

  it('interpolates 4 kHz from 3 kHz and 6 kHz on log-frequency axis', () => {
    const result = resolveLevelAtFrequency(
      [
        { frequencyHz: 2000, levelDb: 50 },
        { frequencyHz: 3000, levelDb: 55 },
        { frequencyHz: 6000, levelDb: 65 },
      ],
      4000,
    )
    expect(result.source).toBe('interpolated')
    expect(result.valueDb).not.toBeNull()
    expect(result.valueDb!).toBeGreaterThan(55)
    expect(result.valueDb!).toBeLessThan(65)
  })

  it('returns missing outside tested range (no extrapolation)', () => {
    const result = resolveLevelAtFrequency(
      [
        { frequencyHz: 500, levelDb: 20 },
        { frequencyHz: 4000, levelDb: 60 },
      ],
      8000,
    )
    expect(result.source).toBe('missing')
    expect(result.valueDb).toBeNull()
  })

  it('uses nearest within tolerance as measured', () => {
    const result = resolveLevelAtFrequency([{ frequencyHz: 1587, levelDb: 42 }], 1500)
    expect(result.source).toBe('measured')
    expect(result.valueDb).toBe(42)
  })
})
