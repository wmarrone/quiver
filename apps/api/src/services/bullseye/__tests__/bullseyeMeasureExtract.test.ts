import { describe, expect, it } from 'vitest'

import { extractBullseyeMeasurements } from '../bullseyeMeasureExtract'

describe('extractBullseyeMeasurements', () => {
  const dualLevelRems = {
    noahStandardVersion: '500',
    earSide: 'left' as const,
    targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
    targetSpl: [{ frequencyHz: 1000, levelDb: 67.9 }],
    signalLevelDbSpl: 65,
    targetMode: 'spl' as const,
    curves: [
      {
        kind: 'unaided' as const,
        signalLevelDbSpl: 70,
        points: [{ frequencyHz: 1000, levelDb: 54 }],
      },
      {
        kind: 'aided' as const,
        signalLevelDbSpl: 65,
        points: [{ frequencyHz: 1000, levelDb: 54.4 }],
      },
      {
        kind: 'aided' as const,
        signalLevelDbSpl: 80,
        points: [{ frequencyHz: 1000, levelDb: 69.7 }],
      },
    ],
  }

  it('uses 65 dB aided SPL and SPL target for Bullseye maps', () => {
    const extracted = extractBullseyeMeasurements(null, [dualLevelRems])
    expect(extracted?.targetRemUnit).toBe('spl')
    expect(extracted?.signalLevelDbSpl).toBe(65)
    expect(extracted?.targetRem.left[1000]).toBeCloseTo(67.9, 1)
    expect(extracted?.actualRem.left[1000]).toBe(54.4)
  })

  it('compares gain to insertion in gain mode', () => {
    const gainRems = {
      ...dualLevelRems,
      targetMode: 'gain' as const,
      targetSpl: undefined,
      curves: [
        ...dualLevelRems.curves,
        {
          kind: 'insertion' as const,
          signalLevelDbSpl: 65,
          points: [{ frequencyHz: 1000, levelDb: 6.2 }],
        },
      ],
    }
    const extracted = extractBullseyeMeasurements(null, [gainRems])
    expect(extracted?.targetRemUnit).toBe('gain')
    expect(extracted?.targetRem.left[1000]).toBe(13.9)
    expect(extracted?.actualRem.left[1000]).toBe(6.2)
  })

  it('recomputes target SPL from legacy targets and unaided curve', () => {
    const legacy = {
      noahStandardVersion: '500',
      earSide: 'right' as const,
      targets: [{ frequencyHz: 1000, levelDb: 20 }],
      curves: [
        {
          kind: 'unaided' as const,
          points: [{ frequencyHz: 1000, levelDb: 55 }],
        },
        {
          kind: 'aided' as const,
          signalLevelDbSpl: 65,
          points: [{ frequencyHz: 1000, levelDb: 73 }],
        },
      ],
    }
    const extracted = extractBullseyeMeasurements(null, [legacy])
    expect(extracted?.targetRem.left[1000]).toBeUndefined()
    expect(extracted?.targetRem.right[1000]).toBe(75)
    expect(extracted?.actualRem.right[1000]).toBe(73)
  })
})
