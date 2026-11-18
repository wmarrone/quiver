import { describe, expect, it } from 'vitest'
import {
  ASI_ALLOW_CONVERTED_SPL,
  countAudiogramLevelSources,
  extractAsiMeasurements,
  extractAudiogramAtFrequencies,
  toAsiEarFreqMap,
  toAsiEarSourceMap,
} from '../asiMeasureExtract'

const CONVERTED_POINT = {
  frequencyHz: 1000,
  levelDb: 70,
  levelUnit: 'spl' as const,
  status: 'Normal' as const,
  masked: false,
  hearingLevelDbConverted: 59,
  conversion: {
    source: 'ansi_s3_6' as const,
    edition: 'ansi_s3_6_2025' as const,
    tableId: 'stub_not_a_standard',
    tableVersion: '0.0.0-stub',
    lookup: {
      frequencyHz: 1000,
      transducer: 'headphone' as const,
      earphoneModel: 'stub-earphone-a',
    },
  },
}

describe('asiMeasureExtract', () => {
  it('QVR-75-AC26: shipped ASI conversion gate is false', () => {
    expect(ASI_ALLOW_CONVERTED_SPL).toBe(false)
  })

  it('QVR-75-AC5: unconverted spl stays out of the asi maps', () => {
    const extracted = extractAsiMeasurements(
      {
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                conversionWithheld: { reason: 'missing_frequency' },
              },
              { frequencyHz: 2000, levelDb: 35, levelUnit: 'hl', status: 'Normal', masked: false },
            ],
          },
        ],
      },
      [],
      { allowConvertedSpl: true },
    )

    expect(extracted.audiogramPrimary.left[1000]).toBeUndefined()
    expect(extracted.audiogramStrict.left[1000]).toBeUndefined()
    expect(extracted.audiogramPrimary.left[2000]?.valueDb).toBe(35)
    expect(extracted.audiogramLevelSources?.withheldSpl).toBe(1)
    expect(extracted.audiogramLevelSources?.measuredHl).toBe(1)
  })

  it('QVR-75-AC26: closed gate withholds converted spl from the asi map', () => {
    const audg = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [CONVERTED_POINT],
        },
      ],
    }

    const closed = extractAsiMeasurements(audg, [])
    expect(closed.audiogramPrimary.left[1000]).toBeUndefined()
    expect(closed.audiogramStrict.left[1000]).toBeUndefined()
    expect(closed.audiogramLevelSources).toEqual({
      measuredHl: 0,
      convertedFromSpl: { device: 0, ansi_s3_6: 0, iso_389_7: 0 },
      withheldSpl: 1,
      withheldUnknown: 0,
    })

    const open = extractAsiMeasurements(audg, [], { allowConvertedSpl: true })
    expect(open.audiogramPrimary.left[1000]).toEqual({ valueDb: 59, source: 'measured' })
    expect(open.audiogramStrict.left[1000]).toEqual({ valueDb: 59, source: 'measured' })
    expect(open.audiogramLevelSources).toEqual({
      measuredHl: 0,
      convertedFromSpl: { device: 0, ansi_s3_6: 1, iso_389_7: 0 },
      withheldSpl: 0,
      withheldUnknown: 0,
    })
  })

  it('QVR-75-AC23: corrupted conversion counts in withheldSpl', () => {
    const audg = {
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
              hearingLevelDbConverted: 59,
              conversion: {
                source: 'ansi_s3_6',
                edition: 'corrupted_edition',
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.0-stub',
                lookup: { frequencyHz: 1000, transducer: 'headphone' },
              },
            },
            {
              frequencyHz: 2000,
              levelDb: 50,
              levelUnit: 'unknown',
              status: 'Normal',
              masked: false,
            },
          ],
        },
      ],
    }

    const extracted = extractAsiMeasurements(audg, [], { allowConvertedSpl: true })
    expect(extracted.audiogramPrimary.left[1000]).toBeUndefined()
    expect(extracted.audiogramLevelSources).toEqual({
      measuredHl: 0,
      convertedFromSpl: { device: 0, ansi_s3_6: 0, iso_389_7: 0 },
      withheldSpl: 1,
      withheldUnknown: 1,
    })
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
    expect(countAudiogramLevelSources({ invalid: true })).toEqual({
      measuredHl: 0,
      convertedFromSpl: { device: 0, ansi_s3_6: 0, iso_389_7: 0 },
      withheldSpl: 0,
      withheldUnknown: 0,
    })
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
