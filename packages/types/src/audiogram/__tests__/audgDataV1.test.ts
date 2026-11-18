import { describe, expect, it } from 'vitest'
import {
  AUDG_CONVERSION_EDITIONS,
  AUDG_CONVERSION_SOURCES,
  audgDataV1Schema,
  audgDataV1WriteSchema,
  canonicalizeTonePointStatus,
  formatAudgConversionSource,
  hearingLevelDb,
  isAcScoringEar,
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  sanitizeAudgTonePointConversion,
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
  it('keeps Normal and NoResponse as thresholds, including spaced forms', () => {
    expect(canonicalizeTonePointStatus('Normal')).toBe('Normal')
    expect(canonicalizeTonePointStatus(' normal ')).toBe('Normal')
    expect(canonicalizeTonePointStatus('NoResponse')).toBe('NoResponse')
    expect(canonicalizeTonePointStatus('No Response')).toBe('NoResponse')
    expect(isNoResponseStatus('NoResponse')).toBe(true)
    expect(isNoResponseStatus('contains noresponse inside')).toBe(true)
    expect(canonicalizeTonePointStatus('contains noresponse inside')).toBe('Unrecognized')
    expect(canonicalizeTonePointStatus('VendorNoResponseX')).toBe('Unrecognized')
    expect(isNoResponseStatus('VendorNoResponseX')).toBe(true)
    expect(isToneThreshold('VendorNoResponseX')).toBe(false)
    expect(isToneThreshold('Normal')).toBe(true)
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

  it('parses SF, binaural, and an optional transducer', () => {
    const parsed = audgDataV1Schema.parse({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'binaural',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
      ],
    })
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
    expect(hearingLevelDb({ levelDb: Number.NaN, levelUnit: 'spl' })).toBeNull()
    expect(hearingLevelDb({ levelDb: 40, levelUnit: 'nope' as never })).toBeNull()
  })

  it('QVR-75-AC8: hearingLevelDb reads the stored converted value', () => {
    expect(
      hearingLevelDb({
        levelDb: 70,
        levelUnit: 'spl',
        hearingLevelDbConverted: 59,
        conversion: {
          source: 'ansi_s3_6',
          edition: 'ansi_s3_6_2025',
          tableId: 'stub_not_a_standard',
          tableVersion: '0.0.0-stub',
          lookup: {
            frequencyHz: 1000,
            transducer: 'headphone',
            earphoneModel: 'stub-earphone-a',
          },
        },
      }),
    ).toBe(59)

    expect(
      hearingLevelDb({
        levelDb: 80,
        levelUnit: 'spl',
        hearingLevelDbConverted: 25,
        conversion: {
          source: 'iso_389_7',
          edition: 'iso_389_7_2019',
          tableId: 'stub_not_a_standard',
          tableVersion: '0.0.0-stub',
          lookup: {
            frequencyHz: 1000,
            transducer: 'sound_field',
          },
        },
      }),
    ).toBe(25)

    expect(
      hearingLevelDb({
        levelDb: 60,
        levelUnit: 'spl',
        hearingLevelDbConverted: 42,
        conversion: {
          source: 'device',
          lookup: {
            frequencyHz: 1000,
            transducer: 'insert',
          },
        },
      }),
    ).toBe(42)
  })

  it('QVR-75-AC8: a converted number without conversion reads as null', () => {
    expect(
      hearingLevelDb({
        levelDb: 70,
        levelUnit: 'spl',
        hearingLevelDbConverted: 59,
      }),
    ).toBeNull()

    expect(
      hearingLevelDb({
        levelDb: 70,
        levelUnit: 'spl',
        hearingLevelDbConverted: Number.NaN,
        conversion: {
          source: 'device',
          lookup: { frequencyHz: 1000, transducer: 'insert' },
        },
      }),
    ).toBeNull()

    expect(
      hearingLevelDb({
        levelDb: 70,
        levelUnit: 'spl',
        hearingLevelDbConverted: 59,
        conversion: {
          source: 'device',
          lookup: { frequencyHz: 1000, transducer: 'insert' },
        },
        conversionWithheld: { reason: 'table_unavailable' },
      }),
    ).toBeNull()
  })

  it('QVR-75-AC23: corrupted conversion drops the pair and the document still parses', () => {
    expect(AUDG_CONVERSION_SOURCES).toEqual(['device', 'ansi_s3_6', 'iso_389_7'])
    expect(AUDG_CONVERSION_EDITIONS).toEqual(['ansi_s3_6_2025', 'iso_389_7_2019'])

    const doc = {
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
                edition: 'invented_edition_1999',
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.0-stub',
                lookup: { frequencyHz: 1000, transducer: 'headphone' },
              },
            },
            {
              frequencyHz: 2000,
              levelDb: 65,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 44,
              conversion: {
                source: 'unknown_source',
                lookup: { frequencyHz: 2000, transducer: 'headphone' },
              },
            },
            {
              frequencyHz: 4000,
              levelDb: 50,
              levelUnit: 'hl',
              status: 'Normal',
              masked: false,
              hearingLevelDbConverted: 39,
              conversion: {
                source: 'device',
                lookup: { frequencyHz: 4000, transducer: 'headphone' },
              },
            },
            {
              frequencyHz: 500,
              levelDb: 60,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              conversionWithheld: { reason: 'bone' },
            },
            {
              frequencyHz: 750,
              levelDb: 60,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              conversionWithheld: { reason: 'not_a_valid_reason' },
            },
          ],
        },
      ],
    }

    const parsed = audgDataV1Schema.parse(doc)
    const pts = parsed.ears[0]!.tonePoints
    expect(pts[0]?.hearingLevelDbConverted).toBeUndefined()
    expect(pts[0]?.conversion).toBeUndefined()
    expect(hearingLevelDb(pts[0]!)).toBeNull()

    expect(pts[1]?.hearingLevelDbConverted).toBeUndefined()
    expect(pts[1]?.conversion).toBeUndefined()
    expect(hearingLevelDb(pts[1]!)).toBeNull()

    expect(pts[2]?.hearingLevelDbConverted).toBeUndefined()
    expect(pts[2]?.conversion).toBeUndefined()
    expect(hearingLevelDb(pts[2]!)).toBe(50)

    expect(pts[3]?.conversionWithheld).toEqual({ reason: 'bone' })
    expect(pts[4]?.conversionWithheld).toBeUndefined()

    expect(sanitizeAudgTonePointConversion('not-an-object')).toBe('not-an-object')
  })

  it('strict write schema rejects lone halves, non-spl conversion metadata, and mixed conversion+withheld', () => {
    const base = (point: Record<string, unknown>) => ({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 70,
              levelUnit: 'spl',
              status: 'Normal',
              masked: false,
              ...point,
            },
          ],
        },
      ],
    })

    expect(audgDataV1WriteSchema.safeParse(base({ hearingLevelDbConverted: 59 })).success).toBe(
      false,
    )
    expect(
      audgDataV1WriteSchema.safeParse(
        base({
          levelUnit: 'hl',
          conversionWithheld: { reason: 'bone' },
        }),
      ).success,
    ).toBe(false)
    expect(
      audgDataV1WriteSchema.safeParse(
        base({
          hearingLevelDbConverted: 59,
          conversion: {
            source: 'device',
            lookup: { frequencyHz: 1000, transducer: 'insert' },
          },
          conversionWithheld: { reason: 'bone' },
        }),
      ).success,
    ).toBe(false)
  })

  it('formats conversion sources and detects aided hearing-instrument conditions', () => {
    expect(formatAudgConversionSource('ansi_s3_6')).toBe('ANSI S3.6-2025')
    expect(formatAudgConversionSource('iso_389_7')).toBe('ISO 389-7:2019')
    expect(formatAudgConversionSource('device')).toBe('device')
    expect(formatAudgConversionSource('unexpected' as never)).toBe('')

    expect(isAidedHearingInstrumentCondition(undefined)).toBe(false)
    expect(isAidedHearingInstrumentCondition('   ')).toBe(false)
    expect(isAidedHearingInstrumentCondition('Unaided')).toBe(false)
    expect(isAidedHearingInstrumentCondition('Aided')).toBe(true)
    expect(isAidedHearingInstrumentCondition('aided_1')).toBe(true)
  })
})
