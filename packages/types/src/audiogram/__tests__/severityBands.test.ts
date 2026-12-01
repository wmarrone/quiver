import { describe, expect, it } from 'vitest'
import {
  AUDIOGRAM_SEVERITY_BAND_DEFS,
  AUDIOGRAM_SEVERITY_LABELS,
  FOUR_FREQUENCY_PTA_HZ,
  audiogramSeverityLabelSchema,
  classifyAudiogramSeverity,
} from '../severityBands.js'

describe('QVR-224-AC1d: canonical audiogram severity bands and 4F-PTA classification', () => {
  it('defines the exact 7-row dB HL severity band table using y1 and y2 keys', () => {
    expect(AUDIOGRAM_SEVERITY_BAND_DEFS).toEqual([
      { y1: -10, y2: 15, label: 'Normal' },
      { y1: 16, y2: 25, label: 'Slight' },
      { y1: 26, y2: 40, label: 'Mild' },
      { y1: 41, y2: 55, label: 'Moderate' },
      { y1: 56, y2: 70, label: 'Moderately severe' },
      { y1: 71, y2: 90, label: 'Severe' },
      { y1: 91, y2: 120, label: 'Profound' },
    ])
    expect(AUDIOGRAM_SEVERITY_LABELS).toEqual(AUDIOGRAM_SEVERITY_BAND_DEFS.map((b) => b.label))
    for (const band of AUDIOGRAM_SEVERITY_BAND_DEFS) {
      expect(classifyAudiogramSeverity(band.y2)).toBe(band.label)
      expect(audiogramSeverityLabelSchema.safeParse(band.label).success).toBe(true)
    }
    expect(FOUR_FREQUENCY_PTA_HZ).toEqual([500, 1000, 2000, 4000])
    expect(audiogramSeverityLabelSchema.safeParse('Borderline').success).toBe(false)
  })

  it('classifies upper-bound intervals with no gaps and no rounding', () => {
    const cases: Array<[number, string]> = [
      [-15, 'Normal'],
      [-10, 'Normal'],
      [0, 'Normal'],
      [15, 'Normal'],
      [15.25, 'Slight'],
      [15.5, 'Slight'],
      [25, 'Slight'],
      [25.25, 'Mild'],
      [40, 'Mild'],
      [40.25, 'Moderate'],
      [55, 'Moderate'],
      [55.25, 'Moderately severe'],
      [70, 'Moderately severe'],
      [70.25, 'Severe'],
      [90, 'Severe'],
      [90.5, 'Profound'],
      [120, 'Profound'],
      [130, 'Profound'],
    ]
    for (const [ptaDbHl, expected] of cases) {
      expect(classifyAudiogramSeverity(ptaDbHl)).toBe(expected)
    }
  })

  it('throws on non-finite PTA values', () => {
    expect(() => classifyAudiogramSeverity(Number.NaN)).toThrow(RangeError)
    expect(() => classifyAudiogramSeverity(Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => classifyAudiogramSeverity(Number.NEGATIVE_INFINITY)).toThrow(RangeError)
  })
})
