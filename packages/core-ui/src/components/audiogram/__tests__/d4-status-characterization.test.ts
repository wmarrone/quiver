import { describe, expect, it } from 'vitest'
import { toChartSeries, type AudgDataV1 } from '../audg-data.js'

/**
 * The shape projectAudgFromHimsa stores today for inline synthetic D4 points.
 * CouldNotTest, DidNotTest, and NotMeasurable are drawn as air-conduction
 * thresholds at the placeholder level.
 */
const D4_AUDG: AudgDataV1 = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      tonePoints: [
        { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 91, status: 'CouldNotTest', masked: false },
        { frequencyHz: 2000, levelDb: 82, status: 'DidNotTest', masked: false },
        { frequencyHz: 4000, levelDb: 73, status: 'NotMeasurable', masked: false },
        { frequencyHz: 8000, levelDb: 95, status: 'NoResponse', masked: false },
      ],
    },
  ],
}

describe('D4 chart status', () => {
  it('plots CouldNotTest, DidNotTest, and NotMeasurable as air-conduction thresholds', () => {
    const series = toChartSeries(D4_AUDG)
    const points = series[0]?.points ?? []
    expect(points.map((point) => point.levelDb)).toEqual([20, 91, 82, 73, 95])
    expect(points.map((point) => point.symbolKind)).toEqual([
      'ac_right_circle',
      'ac_right_circle',
      'ac_right_circle',
      'ac_right_circle',
      'ac_right_circle',
    ])
    expect(points.find((point) => point.frequencyHz === 8000)?.noResponse).toBe(true)
    expect(points.every((point) => point.symbolKind.startsWith('ac_'))).toBe(true)
  })
})
