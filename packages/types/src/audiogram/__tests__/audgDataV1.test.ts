import { describe, expect, it } from 'vitest'
import { audgDataV1Schema, isAcScoringEar } from '../audgDataV1.js'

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
