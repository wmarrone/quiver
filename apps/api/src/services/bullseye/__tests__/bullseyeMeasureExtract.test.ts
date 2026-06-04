import { describe, expect, it } from 'vitest'

import sunoRemLevelDbOnlyLeft from './fixtures/sunoRemLevelDbOnly.left.json'
import {
  extractBullseyeMeasurements,
  resolveRemsWithTargetFallback,
} from '../bullseyeMeasureExtract'

describe('extractBullseyeMeasurements', () => {
  const dualLevelRems = {
    noahStandardVersion: '500',
    earSide: 'left' as const,
    targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
    targetSpl: [{ frequencyHz: 1000, levelDb: 67.9 }],
    signalLevelDbSpl: 65,
    targetMode: 'gain' as const,
    curves: [
      {
        kind: 'unaided' as const,
        signalLevelDbSpl: 70,
        points: [{ frequencyHz: 1000, levelDb: 54, inputDb: 54.3, outputDb: 54 }],
      },
      {
        kind: 'aided' as const,
        signalLevelDbSpl: 65,
        points: [{ frequencyHz: 1000, levelDb: 60.3, inputDb: 54, outputDb: 60.3 }],
      },
      {
        kind: 'aided' as const,
        signalLevelDbSpl: 80,
        points: [{ frequencyHz: 1000, levelDb: 69.7 }],
      },
    ],
  }

  it('uses NAL REIG targets and computes REIG from I/O at 65 dB', () => {
    const extracted = extractBullseyeMeasurements(null, [dualLevelRems])
    expect(extracted?.targetRemUnit).toBe('gain')
    expect(extracted?.signalLevelDbSpl).toBe(65)
    expect(extracted?.targetRem.left[1000]).toBeCloseTo(13.9, 1)
    expect(extracted?.reugGain.left[1000]).toBeCloseTo(-0.3, 1)
    expect(extracted?.reagGain.left[1000]).toBeCloseTo(6.3, 1)
    expect(extracted?.actualRem.left[1000]).toBeCloseTo(6.6, 1)
  })

  it('derives actual REIG from I/O when insertion curve is also present', () => {
    const gainRems = {
      ...dualLevelRems,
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
    expect(extracted?.reugGain.left[1000]).toBeCloseTo(-0.3, 1)
    expect(extracted?.reagGain.left[1000]).toBeCloseTo(6.3, 1)
    expect(extracted?.actualRem.left[1000]).toBeCloseTo(6.6, 1)
  })

  it('uses legacy output-only fallback for REIG when I/O is absent', () => {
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
    expect(extracted?.targetRem.right[1000]).toBe(20)
    expect(extracted?.reugGain.right[1000]).toBeUndefined()
    expect(extracted?.reagGain.right[1000]).toBeUndefined()
    expect(extracted?.actualRem.right[1000]).toBe(18)
  })

  it('actual REIG equals REAG gain minus REUG gain when I/O is present', () => {
    const extracted = extractBullseyeMeasurements(null, [dualLevelRems])
    const reug = extracted?.reugGain.left[1000]
    const reag = extracted?.reagGain.left[1000]
    const actual = extracted?.actualRem.left[1000]
    expect(reug).toBeCloseTo(-0.3, 1)
    expect(reag).toBeCloseTo(6.3, 1)
    expect(actual).toBeCloseTo((reag ?? 0) - (reug ?? 0), 1)
  })

  it('Suno levelDb-only REM: SPL breakdown, insertion REIG, nearest Noah Hz', () => {
    const extracted = extractBullseyeMeasurements(null, [sunoRemLevelDbOnlyLeft])
    expect(extracted?.reugGain.left[250]).toBeUndefined()
    expect(extracted?.reagGain.left[1000]).toBeUndefined()
    expect(extracted?.reurSpl.left[250]).toBeCloseTo(56.1, 1)
    expect(extracted?.rearSpl.left[250]).toBeCloseTo(58.0, 1)
    expect(extracted?.actualRem.left[250]).toBeCloseTo(0.1, 1)
    expect(extracted?.actualRem.left[1000]).toBeCloseTo(6.2, 1)
    expect(extracted?.targetRem.left[1000]).toBeCloseTo(13.9, 1)
    expect(extracted?.targetRem.left[1500]).toBeCloseTo(25.1, 1)
    expect(extracted?.actualRem.left[1500]).toBeCloseTo(15.7, 1)
    expect(extracted?.actualRem.left[3000]).toBeCloseTo(13.2, 1)
    expect(extracted?.actualRem.left[6000]).toBeCloseTo(17.1, 1)
  })
})

describe('resolveRemsWithTargetFallback', () => {
  const withTargets = {
    slug: 'rems-with-targets',
    observedAt: new Date('2025-01-15'),
    data: {
      noahStandardVersion: '500',
      earSide: 'left',
      targetGains: [{ frequencyHz: 1000, levelDb: 15 }],
      curves: [],
    },
  }

  const withoutTargets = {
    slug: 'rems-no-targets',
    observedAt: new Date('2025-02-06'),
    data: {
      noahStandardVersion: '500',
      earSide: 'left',
      curves: [
        {
          kind: 'aided',
          signalLevelDbSpl: 65,
          points: [{ frequencyHz: 1000, levelDb: 60, inputDb: 54, outputDb: 60 }],
        },
      ],
    },
  }

  it('merges targets from a prior session when current session lacks them', () => {
    const { remsDataList, targetProvenance } = resolveRemsWithTargetFallback({
      audgObservedAt: new Date('2025-01-01'),
      selectedMeasures: [withoutTargets],
      allPatientRemMeasures: [withoutTargets, withTargets],
    })
    expect(remsDataList).toHaveLength(1)
    expect(targetProvenance?.source).toBe('prior_session')
    expect(targetProvenance?.priorRemMeasureSlug).toBe('rems-with-targets')

    const extracted = extractBullseyeMeasurements(null, remsDataList)
    expect(extracted?.targetRem.left[1000]).toBe(15)
  })
})
