import { describe, expect, it } from 'vitest'
import {
  audgDataV1Schema,
  canonicalizeTonePointStatus,
  isAcScoringEar,
  isNoResponseStatus,
  isToneThreshold,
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
  })
})

describe('audgDataV1Schema', () => {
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
})
