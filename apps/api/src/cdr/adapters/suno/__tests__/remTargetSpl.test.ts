import { describe, expect, it } from 'vitest'

import {
  computeTargetSpl,
  gainModeActualAtFrequency,
  levelAtFrequency,
  pickRemCurveBySignalLevel,
  pickRemTargetsBySignalLevel,
  resolveRemsForBullseye,
  type RemCurve,
} from '../remTargetSpl'

describe('pickRemTargetsBySignalLevel', () => {
  it('prefers the block closest to 65 dB SPL', () => {
    const picked = pickRemTargetsBySignalLevel(
      [
        {
          signalLevelDbSpl: 50,
          points: [{ frequencyHz: 1000, levelDb: 21 }],
        },
        {
          signalLevelDbSpl: 65,
          points: [{ frequencyHz: 1000, levelDb: 13.9 }],
        },
      ],
      65,
    )
    expect(picked?.signalLevelDbSpl).toBe(65)
    expect(levelAtFrequency(picked!.points, 1000)).toBe(13.9)
  })
})

describe('pickRemCurveBySignalLevel', () => {
  const curves: RemCurve[] = [
    {
      kind: 'aided',
      signalLevelDbSpl: 65,
      points: [{ frequencyHz: 1000, levelDb: 54.4 }],
    },
    {
      kind: 'aided',
      signalLevelDbSpl: 80,
      points: [{ frequencyHz: 1000, levelDb: 69.7 }],
    },
  ]

  it('selects aided curve at 65 dB for Bullseye', () => {
    const curve = pickRemCurveBySignalLevel(curves, 'aided', 65)
    expect(levelAtFrequency(curve!.points, 1000)).toBe(54.4)
  })
})

describe('computeTargetSpl', () => {
  it('sums unaided SPL and target gain per frequency', () => {
    const targetSpl = computeTargetSpl(
      [{ frequencyHz: 1000, levelDb: 13.9 }],
      [{ frequencyHz: 1000, levelDb: 54 }],
    )
    expect(targetSpl).toEqual([{ frequencyHz: 1000, levelDb: 67.9 }])
  })
})

describe('resolveRemsForBullseye', () => {
  const dualAidedRems = {
    targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
    signalLevelDbSpl: 65,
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
      {
        kind: 'insertion' as const,
        signalLevelDbSpl: 65,
        points: [{ frequencyHz: 1000, levelDb: 6.2 }],
      },
    ],
  }

  it('resolves SPL mode with 65 dB aided curve', () => {
    const resolved = resolveRemsForBullseye(dualAidedRems, 65)
    expect(resolved.targetMode).toBe('spl')
    expect(levelAtFrequency(resolved.targetSpl ?? [], 1000)).toBeCloseTo(67.9, 1)
    expect(levelAtFrequency(resolved.aidedCurve!.points, 1000)).toBe(54.4)
  })

  it('uses insertion curve for gain-mode actual', () => {
    const resolved = resolveRemsForBullseye(
      {
        targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
        targetMode: 'gain',
        curves: dualAidedRems.curves,
      },
      65,
    )
    expect(gainModeActualAtFrequency(resolved, 1000)).toBe(6.2)
  })
})
