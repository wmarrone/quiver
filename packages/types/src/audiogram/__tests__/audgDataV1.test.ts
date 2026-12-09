import { describe, expect, it } from 'vitest'
import {
  audgDataV1Schema,
  canonicalizeTonePointStatus,
  hearingLevelDb,
  isAcScoringEar,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  isUnsupportedSpeechSignalOutput,
  toneThresholdPoints,
} from '../audgDataV1.js'

describe('isAcScoringEar', () => {
  it('is true only for literal AC on a left or right ear', () => {
    expect(isAcScoringEar({ stimulusOutput: 'AC', earSide: 'left' })).toBe(true)
    expect(isAcScoringEar({ stimulusOutput: 'AC', earSide: 'right' })).toBe(true)
    expect(isAcScoringEar({ stimulusOutput: 'AC', earSide: 'binaural' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: 'AC', earSide: 'unknown' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: 'SF', earSide: 'left' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: 'BC', earSide: 'left' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: 'OTHER', earSide: 'left' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: undefined, earSide: 'left' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: '', earSide: 'left' })).toBe(false)
    expect(isAcScoringEar({ stimulusOutput: '   ', earSide: 'left' })).toBe(false)
    expect(isAcScoringEar({ earSide: 'left' })).toBe(false)
  })
})

describe('canonicalizeTonePointStatus', () => {
  it('keeps Normal, AlwaysResponse, and NoResponse as thresholds, including spaced forms', () => {
    expect(canonicalizeTonePointStatus('Normal')).toBe('Normal')
    expect(canonicalizeTonePointStatus(' normal ')).toBe('Normal')
    expect(canonicalizeTonePointStatus('AlwaysResponse')).toBe('AlwaysResponse')
    expect(canonicalizeTonePointStatus('Always Response')).toBe('AlwaysResponse')
    expect(canonicalizeTonePointStatus('NoResponse')).toBe('NoResponse')
    expect(canonicalizeTonePointStatus('No Response')).toBe('NoResponse')
    expect(isNoResponseStatus('NoResponse')).toBe(true)
    expect(isNoResponseStatus('contains noresponse inside')).toBe(true)
    expect(canonicalizeTonePointStatus('contains noresponse inside')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('VendorNoResponseX')).toBe('Unrecognized')
    expect(isNoResponseStatus('VendorNoResponseX')).toBe(true)
    expect(isToneThreshold('VendorNoResponseX')).toBe(false)
    expect(isToneThreshold('Normal')).toBe(true)
    expect(isToneThreshold('AlwaysResponse')).toBe(true)
    expect(isToneThreshold('Always Response')).toBe(true)
    expect(isToneThreshold('No Response')).toBe(true)
  })

  it('maps CNT, DNT, and NotMeasurable, and treats unknown or missing as Unrecognized', () => {
    expect(canonicalizeTonePointStatus('CouldNotTest')).toBe('CouldNotTest')
    expect(canonicalizeTonePointStatus('Could Not Test')).toBe('CouldNotTest')
    expect(canonicalizeTonePointStatus('DidNotTest')).toBe('DidNotTest')
    expect(canonicalizeTonePointStatus('Did Not Test')).toBe('DidNotTest')
    expect(canonicalizeTonePointStatus('NotMeasurable')).toBe('NotMeasurable')
    expect(canonicalizeTonePointStatus('Not Measurable')).toBe('NotMeasurable')
    expect(canonicalizeTonePointStatus('')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('   ')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('Unknown')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('CNT')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('DNT')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('NM')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('VendorFutureStatus')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus(undefined)).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus(null)).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus(12)).toBe('Unrecognized')
    for (const status of ['CouldNotTest', 'DidNotTest', 'NotMeasurable', 'Unrecognized', '']) {
      expect(isToneThreshold(status)).toBe(false)
    }
    const kept = toneThresholdPoints([
      { frequencyHz: 500, levelDb: 20, status: 'Normal' },
      { frequencyHz: 1000, levelDb: 91, status: 'CouldNotTest' },
      { frequencyHz: 2000, levelDb: null, status: 'NoResponse' },
      { frequencyHz: 4000, status: 'normal' },
      { frequencyHz: 8000, levelDb: Number.NaN, status: 'NoResponse' },
    ])
    expect(kept).toEqual([{ frequencyHz: 500, levelDb: 20, status: 'Normal' }])
  })

  it('parses a stored normal string and a spaced non-threshold without dropping the document', () => {
    const parsed = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          tonePoints: [
            { frequencyHz: 500, levelDb: 15, status: 'normal', masked: false },
            { frequencyHz: 1000, status: 'Could Not Test', masked: false },
            { frequencyHz: 2000, levelDb: 40, masked: true },
          ],
        },
      ],
    })
    expect(parsed.ears[0]?.tonePoints.map((point) => point.status)).toEqual([
      'Normal',
      'CouldNotTest',
      'Unrecognized',
    ])
    expect(parsed.ears[0]?.tonePoints[1]?.levelDb).toBeUndefined()
  })
})

describe('audgDataV1Schema', () => {
  it('requires a level on a threshold and allows a non-threshold to omit one', () => {
    expect(
      audgDataV1Schema.safeParse({
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            tonePoints: [{ frequencyHz: 1000, status: 'Normal', masked: false }],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      audgDataV1Schema.safeParse({
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            tonePoints: [{ frequencyHz: 1000, status: 'AlwaysResponse', masked: false }],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      audgDataV1Schema.safeParse({
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            tonePoints: [{ frequencyHz: 1000, status: 'NoResponse', masked: false }],
          },
        ],
      }).success,
    ).toBe(false)
    const placeholder = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          tonePoints: [{ frequencyHz: 1000, status: 'CouldNotTest', masked: false }],
        },
      ],
    })
    expect(placeholder.ears[0]?.tonePoints[0]?.levelDb).toBeUndefined()
    expect(placeholder.ears[0]?.tonePoints[0]?.status).toBe('CouldNotTest')
  })

  it('parses SF, binaural, an optional transducer, and convertedFromDataStandard', () => {
    const parsed = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      convertedFromDataStandard: '200',
      ears: [
        {
          earSide: 'binaural',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(parsed.convertedFromDataStandard).toBe('200')
    expect(parsed.ears[0]?.stimulusOutput).toBe('SF')
    expect(parsed.ears[0]?.earSide).toBe('binaural')
    expect(parsed.ears[0]?.transducer).toBe('sound_field')
  })

  it('keeps levelUnit optional and rejects a token outside the enum', () => {
    const point = { frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }
    const base = {
      noahStandardVersion: '500',
      ears: [{ earSide: 'left', tonePoints: [point] }],
    }
    expect(audgDataV1Schema.parse(base).ears[0]?.tonePoints[0]?.levelUnit).toBeUndefined()
    expect(
      audgDataV1Schema.parse({
        ...base,
        ears: [{ earSide: 'left', tonePoints: [{ ...point, levelUnit: 'spl' }] }],
      }).ears[0]?.tonePoints[0]?.levelUnit,
    ).toBe('spl')
    expect(
      audgDataV1Schema.safeParse({
        ...base,
        ears: [{ earSide: 'left', tonePoints: [{ ...point, levelUnit: 'dB' }] }],
      }).success,
    ).toBe(false)
  })

  it('parses optional weber and additionalMasking, and a row written before them', () => {
    const withFields = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      ears: [],
      weber: {
        earSide: 'binaural',
        transducer: 'bone',
        points: [{ frequencyHz: 500, lateralization: 'midline' }],
      },
      additionalMasking: [
        {
          frequencyHz: 1000,
          maskingLevelDb: 40,
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
        },
      ],
    })
    expect(withFields.weber?.earSide).toBe('binaural')
    expect(withFields.weber?.points[0]?.lateralization).toBe('midline')
    expect(withFields.additionalMasking?.[0]?.maskingLevelDb).toBe(40)
    expect(isAcScoringEar(withFields.weber!)).toBe(false)

    const legacy = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(legacy.weber).toBeUndefined()
    expect(legacy.additionalMasking).toBeUndefined()
    expect(legacy.ears[0]?.stimulusOutput).toBe('AC')
  })

  it('parses Format 502 nested additionalMaskingPoint on tone and speech points and requires threshold levelDb', () => {
    const parsed = audgDataV1Schema.parse({
      noahStandardVersion: '502',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: {
                levelDb: 30,
                maskingLevelDb: 40,
                status: 'Always Response',
              },
            },
            {
              frequencyHz: 1500,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: {
                maskingLevelDb: 40,
                status: 'NotMeasurable',
              },
            },
          ],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          points: [
            {
              stimulusLevelDb: 50,
              maskingLevelDb: 60,
              scorePercent: 100,
              status: 'AlwaysResponse',
              additionalMaskingPoint: {
                stimulusLevelDb: 60,
                maskingLevelDb: 80,
                status: 'AlwaysResponse',
              },
            },
          ],
        },
      ],
    })
    expect(parsed.ears[0]?.tonePoints[0]?.additionalMaskingPoint).toEqual({
      levelDb: 30,
      maskingLevelDb: 40,
      status: 'AlwaysResponse',
    })
    expect(parsed.ears[0]?.tonePoints[1]?.additionalMaskingPoint?.status).toBe('NotMeasurable')
    expect(parsed.speechDiscrimination?.[0]?.points[0]?.additionalMaskingPoint).toEqual({
      stimulusLevelDb: 60,
      maskingLevelDb: 80,
      status: 'AlwaysResponse',
    })
    expect(
      audgDataV1Schema.safeParse({
        noahStandardVersion: '502',
        ears: [
          {
            earSide: 'right',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 10,
                status: 'Normal',
                masked: false,
                additionalMaskingPoint: { status: 'Normal', maskingLevelDb: 40 },
              },
            ],
          },
        ],
      }).success,
    ).toBe(false)
  })
})

describe('QVR-67-AC2 optional comfort fields', () => {
  it('keeps optional comfort collections and speech maskingLevelDb, and still requires a Normal level', () => {
    const parsed = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      ears: [],
      mostComfortableLevel: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
      ],
      speechMostComfortableLevel: [
        {
          earSide: 'right',
          points: [{ stimulusLevelDb: 80, scorePercent: 90, status: 'Normal', maskingLevelDb: 30 }],
        },
      ],
      speechUncomfortableLevel: [
        { earSide: 'left', points: [{ stimulusLevelDb: 90, status: 'Normal' }] },
      ],
    })
    expect(parsed.mostComfortableLevel?.[0]?.tonePoints[0]?.levelDb).toBe(40)
    expect(parsed.speechMostComfortableLevel?.[0]?.points[0]?.maskingLevelDb).toBe(30)
    expect(parsed.speechUncomfortableLevel?.[0]?.points[0]?.stimulusLevelDb).toBe(90)
    expect(parsed.speechDiscrimination).toBeUndefined()

    const missingLevel = audgDataV1Schema.safeParse({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          tonePoints: [{ frequencyHz: 1000, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(missingLevel.success).toBe(false)
  })
})

describe('hearingLevelDb', () => {
  it('uses the raw level for hearing level and withholds SPL and unknown', () => {
    expect(hearingLevelDb({})).toBeNull()
    expect(hearingLevelDb({ levelDb: null })).toBeNull()
    expect(hearingLevelDb({ levelDb: 40 })).toBe(40)
    expect(hearingLevelDb({ levelDb: 40, levelUnit: 'hl' })).toBe(40)
    expect(hearingLevelDb({ levelDb: 40, levelUnit: null })).toBe(40)
    expect(hearingLevelDb({ levelDb: 40, levelUnit: 'spl' })).toBeNull()
    expect(hearingLevelDb({ levelDb: 40, levelUnit: 'unknown' })).toBeNull()
    expect(hearingLevelDb({ levelDb: Number.NaN, levelUnit: 'hl' })).toBeNull()
    expect(hearingLevelDb({ levelDb: 40, levelUnit: 'nope' as never })).toBeNull()
  })
})

describe('isAidedHearingInstrumentCondition', () => {
  it('detects aided hearing-instrument conditions and treats unaided or blank as not aided', () => {
    expect(isAidedHearingInstrumentCondition(undefined)).toBe(false)
    expect(isAidedHearingInstrumentCondition('   ')).toBe(false)
    expect(isAidedHearingInstrumentCondition('Unaided')).toBe(false)
    expect(isAidedHearingInstrumentCondition('Aided')).toBe(true)
    expect(isAidedHearingInstrumentCondition('aided_1')).toBe(true)
  })
})

describe('isUnsupportedSpeechSignalOutput', () => {
  it('matches only Unknown and NoSignalOutput placeholder tokens case-insensitively', () => {
    expect(isUnsupportedSpeechSignalOutput('Unknown')).toBe(true)
    expect(isUnsupportedSpeechSignalOutput(' unknown ')).toBe(true)
    expect(isUnsupportedSpeechSignalOutput('NoSignalOutput')).toBe(true)
    expect(isUnsupportedSpeechSignalOutput(' nosignaloutput ')).toBe(true)
    expect(isUnsupportedSpeechSignalOutput('AirConductorLeft')).toBe(false)
    expect(isUnsupportedSpeechSignalOutput('VendorCustomOutput')).toBe(false)
    expect(isUnsupportedSpeechSignalOutput('')).toBe(false)
    expect(isUnsupportedSpeechSignalOutput(undefined)).toBe(false)
    expect(isUnsupportedSpeechSignalOutput(null)).toBe(false)
  })
})
