import { describe, expect, it } from 'vitest'
import {
  extractAsiMeasurements,
  extractAudiogramAtFrequencies,
  toAsiEarFreqMap,
  toAsiEarSourceMap,
} from '../asiMeasureExtract'

describe('asiMeasureExtract', () => {
  it('QVR-71 guard: an spl point and an unknown-unit point stay out of the asi maps', () => {
    const extracted = extractAsiMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            tonePoints: [
              { frequencyHz: 1000, levelDb: 70, levelUnit: 'spl', status: 'Normal', masked: false },
              {
                frequencyHz: 4000,
                levelDb: 50,
                levelUnit: 'unknown',
                status: 'Normal',
                masked: false,
              },
              { frequencyHz: 2000, levelDb: 35, levelUnit: 'hl', status: 'Normal', masked: false },
            ],
          },
        ],
      },
      [],
    )

    expect(extracted.audiogramPrimary.left[1000]).toBeUndefined()
    expect(extracted.audiogramStrict.left[1000]).toBeUndefined()
    expect(extracted.audiogramPrimary.left[4000]).toBeUndefined()
    expect(extracted.audiogramStrict.left[4000]).toBeUndefined()
    expect(extracted.audiogramPrimary.left[2000]?.valueDb).toBe(35)
  })

  it('QVR-75-AC19: unaided air-conduction threshold wins over aided in either ear order', () => {
    const unaidedEar = {
      earSide: 'left' as const,
      stimulusOutput: 'AC' as const,
      hearingInstrumentCondition: 'Unaided',
      tonePoints: [{ frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false }],
    }
    const aidedEar = {
      earSide: 'left' as const,
      stimulusOutput: 'AC' as const,
      hearingInstrumentCondition: 'Aided',
      tonePoints: [{ frequencyHz: 1000, levelDb: 62, status: 'Normal', masked: false }],
    }

    const unaidedFirst = extractAudiogramAtFrequencies(
      { noahStandardVersion: '500', ears: [unaidedEar, aidedEar] },
      [1000],
    )
    const aidedFirst = extractAudiogramAtFrequencies(
      { noahStandardVersion: '500', ears: [aidedEar, unaidedEar] },
      [1000],
    )

    expect(unaidedFirst.left[1000]?.valueDb).toBe(41)
    expect(aidedFirst.left[1000]?.valueDb).toBe(41)
  })

  it('extracts REM target and actual REIG maps, handles invalid data, and formats map outputs', () => {
    expect(extractAudiogramAtFrequencies({ invalid: true }, [1000])).toEqual({
      left: {},
      right: {},
    })

    const extracted = extractAsiMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'right',
            stimulusOutput: 'AC',
            tonePoints: [{ frequencyHz: 1000, levelDb: 35, status: 'Normal', masked: false }],
          },
          {
            earSide: 'left',
            stimulusOutput: 'SF',
            tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
          },
        ],
      },
      [
        { nope: true },
        {
          noahStandardVersion: '500',
          earSide: 'binaural',
          targetGains: [{ frequencyHz: 1000, levelDb: 10 }],
          curves: [],
        },
        {
          noahStandardVersion: '500',
          earSide: 'right',
          signalLevelDbSpl: 65,
          targetMode: 'gain',
          targetGains: [{ frequencyHz: 1000, levelDb: 14 }],
          curves: [
            {
              kind: 'insertion',
              signalLevelDbSpl: 65,
              points: [{ frequencyHz: 1000, levelDb: 11 }],
            },
          ],
        },
      ],
      { targetProvenance: { source: 'session' } },
    )

    expect(extracted.targetRemPrimary.right[1000]?.valueDb).toBe(14)
    expect(extracted.actualRemPrimary.right[1000]?.valueDb).toBe(11)

    const freqMap = toAsiEarFreqMap(extracted.audiogramPrimary, [1000, 2000])
    const sourceMap = toAsiEarSourceMap(extracted.audiogramPrimary, [1000, 2000])
    expect(freqMap).toEqual({
      left: { '1000': null, '2000': null },
      right: { '1000': 35, '2000': null },
    })
    expect(sourceMap).toEqual({
      left: { '1000': 'missing', '2000': 'missing' },
      right: { '1000': 'measured', '2000': 'missing' },
    })
  })
})
