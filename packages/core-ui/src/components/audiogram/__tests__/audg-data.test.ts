import { describe, expect, it } from 'vitest'
import {
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_DB_HL_TICKS,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisTicks,
  earDisplayLabel,
  hasPlottableAudiogram,
  parseAudgData,
  toChartSeries,
} from '../audg-data.js'

const SYNTHETIC_AUDG = {
  ears: [
    {
      earSide: 'unknown' as const,
      tonePoints: [
        { masked: false, status: 'Normal', levelDb: 35, frequencyHz: 250 },
        { masked: false, status: 'Normal', levelDb: 30, frequencyHz: 500 },
        { masked: false, status: 'Normal', levelDb: 65, frequencyHz: 2000 },
      ],
    },
    {
      earSide: 'unknown' as const,
      tonePoints: [
        { masked: false, status: 'Normal', levelDb: 30, frequencyHz: 250 },
        { masked: false, status: 'Normal', levelDb: 70, frequencyHz: 4000 },
      ],
    },
  ],
  audiometer: {
    makeModel: 'CELLO',
    serialNumber: 'FAKE-SN-001',
    lastCalibration: '2025-07-15T00:00:00',
  },
  noahStandardVersion: '500',
}

describe('audg-data', () => {
  it('parses valid AUDG v1', () => {
    const data = parseAudgData(SYNTHETIC_AUDG)
    expect(data?.noahStandardVersion).toBe('500')
    expect(data?.ears).toHaveLength(2)
    expect(data?.audiometer?.serialNumber).toBe('FAKE-SN-001')
  })

  it('hasPlottableAudiogram is false for empty ears', () => {
    expect(hasPlottableAudiogram({ noahStandardVersion: '500', ears: [] })).toBe(false)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [{ earSide: 'left', tonePoints: [] }],
      }),
    ).toBe(false)
  })

  it('labels traces with conduction when stimulusOutput is set', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 30, status: 'Normal', masked: false }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'BC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
        },
      ],
    })
    const series = toChartSeries(audg!)
    expect(series[0]?.label).toBe('Right AC')
    expect(series[1]?.label).toBe('Left BC')
  })

  it('toChartSeries sorts by frequency and labels unknown ears', () => {
    const series = toChartSeries(parseAudgData(SYNTHETIC_AUDG)!)
    expect(series).toHaveLength(2)
    expect(series[0]?.label).toBe('Ear 1')
    expect(series[1]?.label).toBe('Ear 2')
    expect(series[0]?.points.map((p) => p.frequencyHz)).toEqual([250, 500, 2000])
    expect(series[0]?.color).toBe('#0000FF')
    expect(series[0]?.symbol).toBe('circle')
    expect(series[1]?.color).toBe('#FF0000')
    expect(series[1]?.symbol).toBe('cross')
  })

  it('exposes standard axis scales', () => {
    expect(audiogramFrequencyAxisTicks()).toEqual([
      125, 250, 500, 1000, 2000, 3000, 4000, 6000, 8000,
    ])
    expect(audiogramDbHlAxisTicks()).toEqual([...AUDIOGRAM_DB_HL_TICKS])
    expect(audiogramDbHlAxisTicks()[0]).toBe(-10)
    expect(audiogramDbHlAxisTicks().at(-1)).toBe(120)
    expect(AUDIOGRAM_DB_HL_DOMAIN).toEqual([-10, 120])
  })

  it('earDisplayLabel maps left and right', () => {
    expect(earDisplayLabel('left', 0)).toBe('Left')
    expect(earDisplayLabel('right', 1)).toBe('Right')
    expect(earDisplayLabel('unknown', 2)).toBe('Ear 3')
  })
})
