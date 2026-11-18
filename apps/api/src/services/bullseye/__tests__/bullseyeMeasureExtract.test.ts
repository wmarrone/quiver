import { describe, expect, it } from 'vitest'

import sunoRemLevelDbOnlyLeft from './fixtures/sunoRemLevelDbOnly.left.json'
import {
  earFreqMapsToMeasurements,
  extractBullseyeMeasurements,
  mergeTargetGainsFromFallback,
  resolveRemsWithTargetFallback,
  selectedMeasuresLackTargets,
  toEarFreqMap,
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
    expect(targetProvenance?.priorMeasureDate).toBe('2025-01-15')
  })

  it('keeps a measure that already has targets and skips a row that does not parse', () => {
    const resolved = resolveRemsWithTargetFallback({
      audgObservedAt: null,
      selectedMeasures: [withTargets, { slug: 'bad', observedAt: null, data: { earSide: 'nope' } }],
      allPatientRemMeasures: [],
    })
    expect(resolved.remsDataList).toEqual([withTargets.data])
    expect(resolved.targetProvenance).toBeUndefined()
  })

  it('keeps the current measure when no earlier target row is eligible', () => {
    const later = {
      ...withTargets,
      slug: 'later',
      observedAt: new Date('2025-03-01'),
    }
    const otherEar = {
      ...withTargets,
      slug: 'other-ear',
      data: { ...withTargets.data, earSide: 'right' },
    }
    const resolved = resolveRemsWithTargetFallback({
      audgObservedAt: new Date('2025-02-01'),
      selectedMeasures: [withoutTargets],
      allPatientRemMeasures: [withoutTargets, later, otherEar],
    })
    expect(resolved.targetProvenance).toBeUndefined()
    expect(resolved.remsDataList).toEqual([withoutTargets.data])
    expect(
      selectedMeasuresLackTargets([withoutTargets, { slug: 'bad', observedAt: null, data: {} }]),
    ).toBe(true)
    expect(selectedMeasuresLackTargets([withTargets])).toBe(false)
  })

  it('keeps a selected measure that already has targets', () => {
    const { remsDataList, targetProvenance } = resolveRemsWithTargetFallback({
      audgObservedAt: null,
      selectedMeasures: [withTargets],
      allPatientRemMeasures: [withTargets],
    })
    expect(remsDataList).toEqual([withTargets.data])
    expect(targetProvenance).toBeUndefined()
  })

  it('keeps a measure with no targets when no prior session qualifies', () => {
    const tooEarly = {
      ...withTargets,
      slug: 'too-early',
      observedAt: new Date('2024-01-01'),
    }
    const { remsDataList, targetProvenance } = resolveRemsWithTargetFallback({
      audgObservedAt: new Date('2025-06-01'),
      selectedMeasures: [withoutTargets],
      allPatientRemMeasures: [withoutTargets, tooEarly],
    })
    expect(remsDataList).toEqual([withoutTargets.data])
    expect(targetProvenance).toBeUndefined()
  })

  it('records a prior session that has no observed date', () => {
    const undated = { ...withTargets, slug: 'undated', observedAt: null }
    const { targetProvenance } = resolveRemsWithTargetFallback({
      audgObservedAt: null,
      selectedMeasures: [{ ...withoutTargets, observedAt: null }],
      allPatientRemMeasures: [{ ...withoutTargets, observedAt: null }, undated],
    })
    expect(targetProvenance?.priorRemMeasureSlug).toBe('undated')
    expect(targetProvenance?.priorMeasureDate).toBeUndefined()
  })

  it('ignores a candidate on the other ear, after the visit, or without targets', () => {
    const otherEar = {
      ...withTargets,
      slug: 'right-ear',
      data: { ...withTargets.data, earSide: 'right' },
    }
    const later = {
      ...withTargets,
      slug: 'later',
      observedAt: new Date('2025-03-01'),
    }
    const noGains = {
      ...withTargets,
      slug: 'no-gains',
      data: { noahStandardVersion: '500', earSide: 'left', curves: [] },
    }
    const { targetProvenance } = resolveRemsWithTargetFallback({
      audgObservedAt: null,
      selectedMeasures: [withoutTargets],
      allPatientRemMeasures: [
        withoutTargets,
        otherEar,
        later,
        noGains,
        { slug: 'bad', observedAt: null, data: { nope: true } },
      ],
    })
    expect(targetProvenance).toBeUndefined()
  })
})

describe('bullseye extract edges', () => {
  it('returns null when no real-ear row can be read', () => {
    expect(extractBullseyeMeasurements({ ears: [] }, [])).toBeNull()
    expect(
      extractBullseyeMeasurements(null, [
        { noahStandardVersion: '500', earSide: 'unknown', curves: [] },
      ]),
    ).toBeNull()
    expect(extractBullseyeMeasurements(null, [{ nope: true }])).toBeNull()
  })

  it('copies a provenance note and withholds an SPL threshold', () => {
    const extracted = extractBullseyeMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            tonePoints: [
              { frequencyHz: 1000, levelDb: 40, levelUnit: 'hl', status: 'Normal', masked: false },
              { frequencyHz: 2000, levelDb: 55, levelUnit: 'spl', status: 'Normal', masked: false },
            ],
          },
          {
            earSide: 'right',
            stimulusOutput: 'BC',
            tonePoints: [
              { frequencyHz: 1000, levelDb: 30, levelUnit: 'hl', status: 'Normal', masked: false },
            ],
          },
        ],
      },
      [
        {
          noahStandardVersion: '500',
          earSide: 'left',
          targetGains: [{ frequencyHz: 1000, levelDb: 12 }],
          curves: [],
        },
      ],
      { targetProvenance: { source: 'session' } },
    )
    expect(extracted?.audiogram.left[1000]).toBe(40)
    expect(extracted?.audiogram.left[2000]).toBeUndefined()
    expect(extracted?.audiogram.right[1000]).toBeUndefined()
    expect(extracted?.targetProvenance).toEqual({ source: 'session' })
  })

  it('does not copy targets across ears or over a measure that already has them', () => {
    const left = {
      noahStandardVersion: '500',
      earSide: 'left' as const,
      curves: [],
    }
    const right = {
      noahStandardVersion: '500',
      earSide: 'right' as const,
      targetGains: [{ frequencyHz: 1000, levelDb: 9 }],
      curves: [],
    }
    expect(mergeTargetGainsFromFallback(left, right)).toBe(left)
    expect(mergeTargetGainsFromFallback(right, left).targetGains?.[0]?.levelDb).toBe(9)
    expect(
      mergeTargetGainsFromFallback(left, { ...left, signalLevelDbSpl: undefined }).targetGains,
    ).toBeUndefined()
  })

  it('maps frequency records and ignores a non-finite cell', () => {
    const mapped = toEarFreqMap({
      left: { 1000: 40 },
      right: {},
    })
    expect(mapped.left['1000']).toBe(40)
    expect(mapped.right['1000']).toBeNull()
    const measurements = earFreqMapsToMeasurements({
      audiogram: { left: { '1000': 40, '2000': Number.NaN }, right: { '1000': null } },
      targetRem: { left: {}, right: { '2000': 10 } },
      actualRem: { left: {}, right: {} },
    })
    expect(measurements.audiogram.left[1000]).toBe(40)
    expect(measurements.audiogram.left[2000]).toBeUndefined()
    expect(measurements.targetRem.right[2000]).toBe(10)
  })
})

describe('bullseye measure edge cases', () => {
  it('returns null when no REM parses or the ear is not left or right', () => {
    expect(extractBullseyeMeasurements(null, [])).toBeNull()
    expect(extractBullseyeMeasurements(null, [{ nope: true }])).toBeNull()
    expect(
      extractBullseyeMeasurements(null, [
        {
          noahStandardVersion: '500',
          earSide: 'unknown',
          targetGains: [{ frequencyHz: 1000, levelDb: 10 }],
        },
      ]),
    ).toBeNull()
  })

  it('does not copy targets across ears or invent them', () => {
    const left = {
      noahStandardVersion: '500',
      earSide: 'left' as const,
      curves: [],
    }
    const right = {
      noahStandardVersion: '500',
      earSide: 'right' as const,
      targetGains: [{ frequencyHz: 1000, levelDb: 12 }],
      curves: [],
    }
    const already = {
      ...left,
      targetGains: [{ frequencyHz: 500, levelDb: 4 }],
    }
    expect(mergeTargetGainsFromFallback(left, right)).toBe(left)
    expect(mergeTargetGainsFromFallback(already, { ...left, targetGains: right.targetGains })).toBe(
      already,
    )
    expect(mergeTargetGainsFromFallback(left, { ...left, curves: [] })).toBe(left)
    const merged = mergeTargetGainsFromFallback(left, {
      ...left,
      targetGains: right.targetGains,
      signalLevelDbSpl: 65,
    })
    expect(merged.targetGains).toEqual(right.targetGains)
  })

  it('reads air-conduction thresholds and ignores non-scoring ears', () => {
    const extracted = extractBullseyeMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            tonePoints: [
              { frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false },
              { frequencyHz: 750, levelDb: 15, status: 'Normal', masked: false },
              { frequencyHz: 2000, levelDb: 55, status: 'CouldNotTest', masked: false },
            ],
          },
          {
            earSide: 'right',
            stimulusOutput: 'BC',
            tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
          },
        ],
      },
      [
        {
          noahStandardVersion: '500',
          earSide: 'left',
          targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
          curves: [],
        },
      ],
    )
    expect(extracted?.audiogram.left[1000]).toBe(40)
    expect(extracted?.audiogram.left).not.toHaveProperty('750')
    expect(extracted?.audiogram.left[2000]).toBeUndefined()
    expect(extracted?.audiogram.right[1000]).toBeUndefined()
    expect(
      extractBullseyeMeasurements({ nope: true }, [
        {
          noahStandardVersion: '500',
          earSide: 'left',
          targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
          curves: [],
        },
      ])?.audiogram,
    ).toEqual({
      left: {},
      right: {},
    })
  })

  it('keeps the selected measure when a fallback stops parsing', () => {
    let versionReads = 0
    const flipping = {
      get noahStandardVersion() {
        versionReads += 1
        return versionReads < 2 ? '500' : undefined
      },
      earSide: 'left' as const,
      targetGains: [{ frequencyHz: 1000, levelDb: 12 }],
      curves: [] as [],
    }
    const selected = {
      slug: 'open',
      observedAt: new Date('2025-02-01'),
      data: { noahStandardVersion: '500', earSide: 'left', curves: [] },
    }
    const { remsDataList, targetProvenance } = resolveRemsWithTargetFallback({
      audgObservedAt: null,
      selectedMeasures: [selected],
      allPatientRemMeasures: [
        selected,
        { slug: 'prior', observedAt: new Date('2025-01-01'), data: flipping },
      ],
    })
    expect(targetProvenance).toBeUndefined()
    expect(remsDataList).toEqual([selected.data])
  })

  it('maps stored frequency cells, including empty and non-finite values', () => {
    const mapped = toEarFreqMap({ left: { 1000: 40 }, right: {} })
    expect(mapped.left['1000']).toBe(40)
    expect(mapped.right['1000']).toBeNull()
    const back = earFreqMapsToMeasurements({
      audiogram: { left: { '1000': 40, '2000': Number.NaN }, right: { '1000': null } },
      targetRem: { left: {}, right: {} },
      actualRem: { left: {}, right: {} },
    })
    expect(back.audiogram.left[1000]).toBe(40)
    expect(back.audiogram.left[2000]).toBeUndefined()
    expect(selectedMeasuresLackTargets([])).toBe(false)
    expect(
      selectedMeasuresLackTargets([
        { slug: 'bad', observedAt: null, data: { nope: true } },
        {
          slug: 'open',
          observedAt: null,
          data: { noahStandardVersion: '500', earSide: 'left', curves: [] },
        },
      ]),
    ).toBe(true)
  })

  it('QVR-75-AC5: unconverted spl stays out of the bullseye map', () => {
    const extracted = extractBullseyeMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'headphone',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                conversionWithheld: { reason: 'missing_earphone_model' },
              },
              { frequencyHz: 2000, levelDb: 35, levelUnit: 'hl', status: 'Normal', masked: false },
            ],
          },
        ],
      },
      [
        {
          noahStandardVersion: '500',
          earSide: 'left',
          targetGains: [{ frequencyHz: 1000, levelDb: 12 }],
          curves: [],
        },
      ],
    )
    expect(extracted?.audiogram.left[1000]).toBeUndefined()
    expect(extracted?.audiogram.left[2000]).toBe(35)
    expect(extracted?.audiogramConverted).toBeUndefined()
  })

  it('QVR-75-AC8: converted values reach the bullseye map through hearingLevelDb', () => {
    const extracted = extractBullseyeMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            tonePoints: [
              {
                frequencyHz: 4000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                hearingLevelDbConverted: 26,
                conversion: {
                  source: 'ansi_s3_6',
                  edition: 'ansi_s3_6_2025',
                  tableId: 'stub_not_a_standard',
                  tableVersion: '0.0.0-stub',
                  lookup: { frequencyHz: 4000, transducer: 'insert' },
                },
              },
              {
                frequencyHz: 1000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                hearingLevelDbConverted: 59,
              },
            ],
          },
        ],
      },
      [
        {
          noahStandardVersion: '500',
          earSide: 'left',
          targetGains: [{ frequencyHz: 1000, levelDb: 12 }],
          curves: [],
        },
      ],
    )
    expect(extracted?.audiogram.left[4000]).toBe(26)
    expect(extracted?.audiogram.left[1000]).toBeUndefined()
  })

  it('QVR-75-AC25: audiogramConverted names the source per cell', () => {
    const extracted = extractBullseyeMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            tonePoints: [
              {
                frequencyHz: 4000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                hearingLevelDbConverted: 26,
                conversion: {
                  source: 'ansi_s3_6',
                  edition: 'ansi_s3_6_2025',
                  tableId: 'stub_not_a_standard',
                  tableVersion: '0.0.0-stub',
                  lookup: { frequencyHz: 4000, transducer: 'insert' },
                },
              },
              { frequencyHz: 1000, levelDb: 30, levelUnit: 'hl', status: 'Normal', masked: false },
            ],
          },
          {
            earSide: 'right',
            stimulusOutput: 'AC',
            transducer: 'headphone',
            tonePoints: [
              {
                frequencyHz: 2000,
                levelDb: 60,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                hearingLevelDbConverted: 42,
                conversion: {
                  source: 'device',
                  lookup: { frequencyHz: 2000, transducer: 'headphone' },
                },
              },
            ],
          },
        ],
      },
      [
        {
          noahStandardVersion: '500',
          earSide: 'left',
          targetGains: [{ frequencyHz: 1000, levelDb: 12 }],
          curves: [],
        },
      ],
    )
    expect(extracted?.audiogramConverted).toEqual({
      left: { 4000: 'ansi_s3_6' },
      right: { 2000: 'device' },
    })
  })
})
