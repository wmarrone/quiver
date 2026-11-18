import { describe, expect, it } from 'vitest'
import { convertStimulusLevel, lookupOffsetDb } from '../convertStimulusLevel'
import { audgReferenceTableSchema } from '../referenceTable'
import { STUB_AUDG_REFERENCE_TABLE } from './fixtures/stubReferenceTable'

describe('convertStimulusLevel', () => {
  it('QVR-75-AC1: device value wins over the S3.6 stub', () => {
    const result = convertStimulusLevel(
      {
        frequencyHz: 1000,
        levelDb: 70,
        earphoneModel: 'stub-earphone-a',
        deviceHearingLevelDb: 42,
      },
      {
        stimulusOutput: 'AC',
        transducer: 'headphone',
      },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({
      leftAsSpl: false,
      value: 42,
      conversion: {
        source: 'device',
        lookup: {
          frequencyHz: 1000,
          transducer: 'headphone',
        },
      },
    })
  })

  it('QVR-75-AC2: air conduction uses the S3.6 stub', () => {
    const result = convertStimulusLevel(
      { frequencyHz: 4000, levelDb: 70 },
      { stimulusOutput: 'AC', transducer: 'insert' },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({
      leftAsSpl: false,
      value: 26,
      conversion: {
        source: 'ansi_s3_6',
        edition: 'ansi_s3_6_2025',
        tableId: 'stub_not_a_standard',
        tableVersion: '0.0.0-stub',
        lookup: {
          frequencyHz: 4000,
          transducer: 'insert',
        },
      },
    })
  })

  it('QVR-75-AC3: sound field uses the ISO stub', () => {
    const result = convertStimulusLevel(
      { frequencyHz: 1000, levelDb: 80 },
      { stimulusOutput: 'SF', transducer: 'sound_field' },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({
      leftAsSpl: false,
      value: 25,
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
    })
  })

  it('QVR-75-AC4: bone stays spl for transducer bone and short token BC', () => {
    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 50, deviceHearingLevelDb: 42 },
        { stimulusOutput: 'BC', transducer: 'bone' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'bone' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 50 },
        { stimulusOutput: 'BC' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'bone' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 50 },
        { stimulusOutput: 'AC', transducer: 'bone' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'bone' })
  })

  it('QVR-75-AC5: missing key stays spl', () => {
    // Missing frequency (2000 Hz is between 1000 Hz and 4000 Hz in the stub — never interpolated).
    expect(
      convertStimulusLevel(
        { frequencyHz: 2000, levelDb: 70 },
        { stimulusOutput: 'AC', transducer: 'insert' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_frequency' })

    // Missing transducer on AC ear.
    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'AC' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_transducer' })

    // Missing transducer section in table (only headphone present, insert absent).
    const headphoneOnly = audgReferenceTableSchema.parse({
      tableId: 'stub_not_a_standard',
      tableVersion: '0.0.0-stub',
      sections: [STUB_AUDG_REFERENCE_TABLE.sections[0]],
    })
    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'AC', transducer: 'insert' },
        headphoneOnly,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_transducer' })
    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'SF', transducer: 'sound_field' },
        headphoneOnly,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_edition' })
  })

  it('QVR-75-AC5: headphone point with no earphone model stays spl when the table is model-keyed', () => {
    const result = convertStimulusLevel(
      { frequencyHz: 1000, levelDb: 70 },
      { stimulusOutput: 'AC', transducer: 'headphone' },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({ leftAsSpl: true, reason: 'missing_earphone_model' })
    expect('value' in result).toBe(false)

    // Unknown earphone model also fails closed without choosing stub-earphone-a.
    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70, earphoneModel: 'other-earphone' },
        { stimulusOutput: 'AC', transducer: 'headphone' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_earphone_model' })
  })

  it('QVR-75-AC22: headphone stub-earphone-a 1000 Hz 70 dB SPL converts to 59 dB HL', () => {
    const result = convertStimulusLevel(
      { frequencyHz: 1000, levelDb: 70 },
      { stimulusOutput: 'AC', transducer: 'headphone', earphoneModel: 'stub-earphone-a' },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({
      leftAsSpl: false,
      value: 59,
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
    })
  })

  it('QVR-75-AC22: headphone stub-earphone-a 4000 Hz 70 dB SPL converts to 48 dB HL', () => {
    const result = convertStimulusLevel(
      { frequencyHz: 4000, levelDb: 70, earphoneModel: 'stub-earphone-a' },
      { stimulusOutput: 'AC', transducer: 'headphone' },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({
      leftAsSpl: false,
      value: 48,
      conversion: {
        source: 'ansi_s3_6',
        edition: 'ansi_s3_6_2025',
        tableId: 'stub_not_a_standard',
        tableVersion: '0.0.0-stub',
        lookup: {
          frequencyHz: 4000,
          transducer: 'headphone',
          earphoneModel: 'stub-earphone-a',
        },
      },
    })
  })

  it('QVR-75-AC22: device value 42 is stored as 42', () => {
    const result = convertStimulusLevel(
      { frequencyHz: 4000, levelDb: 70, deviceHearingLevelDb: 42 },
      { stimulusOutput: 'AC', transducer: 'insert' },
      STUB_AUDG_REFERENCE_TABLE,
    )

    expect(result).toEqual({
      leftAsSpl: false,
      value: 42,
      conversion: {
        source: 'device',
        lookup: {
          frequencyHz: 4000,
          transducer: 'insert',
        },
      },
    })
  })

  it('QVR-75-AC22: same-table round trip recovers the raw SPL from the stored lookup key', () => {
    const rawSpl = 70
    const converted = convertStimulusLevel(
      { frequencyHz: 1000, levelDb: rawSpl, earphoneModel: 'stub-earphone-a' },
      { stimulusOutput: 'AC', transducer: 'headphone' },
      STUB_AUDG_REFERENCE_TABLE,
    )
    if (converted.leftAsSpl || converted.conversion.source === 'device') {
      throw new Error('expected table conversion')
    }

    expect(converted.value).toBe(59)
    const offsetDb = lookupOffsetDb(STUB_AUDG_REFERENCE_TABLE, converted.conversion.lookup)
    expect(offsetDb).toBe(-11)
    expect(converted.value - offsetDb!).toBe(70)
  })

  it('fails closed on unavailable table, stimulus/transducer mismatches, and invalid frequency', () => {
    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'AC', transducer: 'insert' },
        null,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'table_unavailable' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 0, levelDb: 70 },
        { stimulusOutput: 'AC', transducer: 'insert' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_frequency' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70, deviceHearingLevelDb: 42 },
        { stimulusOutput: 'AC' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_transducer' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'AC', transducer: 'sound_field' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'sf_transducer_mismatch' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'SF', transducer: 'headphone' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'sf_transducer_mismatch' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'SF' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'missing_transducer' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'OTHER', transducer: 'sound_field' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'sf_transducer_mismatch' })

    expect(
      convertStimulusLevel(
        { frequencyHz: 1000, levelDb: 70 },
        { stimulusOutput: 'OTHER', transducer: 'insert' },
        STUB_AUDG_REFERENCE_TABLE,
      ),
    ).toEqual({ leftAsSpl: true, reason: 'stimulus_not_convertible' })

    expect(
      lookupOffsetDb(STUB_AUDG_REFERENCE_TABLE, {
        frequencyHz: 1000,
        transducer: 'bone',
      }),
    ).toBeNull()
    expect(
      lookupOffsetDb(STUB_AUDG_REFERENCE_TABLE, {
        frequencyHz: 1000,
        transducer: 'headphone',
      }),
    ).toBeNull()
    expect(
      lookupOffsetDb(STUB_AUDG_REFERENCE_TABLE, {
        frequencyHz: 1000,
        transducer: 'insert',
        earphoneModel: 'unexpected-model',
      }),
    ).toBeNull()
  })
})
