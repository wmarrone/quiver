import { describe, expect, it } from 'vitest'
import {
  AUDIOGRAM_STATUS_MARKER_LANE_DB,
  audiogramPointCaption,
  hasPlottableAudiogram,
  parseAudgData,
  toChartSeries,
  tonePointStatusMarkerLabel,
  type AudgDataV1,
} from '../audg-data.js'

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
  it('assigns status_marker to CouldNotTest, DidNotTest, and NotMeasurable and breaks the threshold line', () => {
    const series = toChartSeries(D4_AUDG)
    const points = series[0]?.points ?? []
    expect(points.map((point) => point.symbolKind)).toEqual([
      'ac_right_circle',
      'status_marker',
      'status_marker',
      'status_marker',
      'ac_right_circle',
    ])
    expect(points.map((point) => point.statusLabel ?? null)).toEqual([
      null,
      'CNT',
      'DNT',
      'NM',
      null,
    ])
    expect(points.map((point) => point.levelDb)).toEqual([20, null, null, null, 95])
    expect(tonePointStatusMarkerLabel('Normal')).toBeNull()
    expect(tonePointStatusMarkerLabel('AlwaysResponse')).toBeNull()
    expect(tonePointStatusMarkerLabel('NoResponse')).toBeNull()
    const noResponse = points.find((point) => point.frequencyHz === 8000)
    expect(noResponse?.noResponse).toBe(true)
    expect(noResponse?.symbolKind).toBe('ac_right_circle')
    expect(noResponse?.levelDb).toBe(95)
    for (const point of points.filter((row) => row.symbolKind === 'status_marker')) {
      expect(point.symbolKind.startsWith('ac_')).toBe(false)
      expect(audiogramPointCaption(point).levelText).toBeNull()
      expect(audiogramPointCaption(point).statusText).toBe(point.statusLabel)
    }
    expect(audiogramPointCaption(noResponse!).statusText).toBe('No response')
    expect(audiogramPointCaption(noResponse!).levelText).toBe('95 dB HL')
  })

  it('parses an unknown status, keeps the ear, and does not plot it as a threshold', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 44, status: 'VendorFutureStatus', masked: false },
          ],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'left',
          points: [{ stimulusLevelDb: 50, status: 'CouldNotTest' }],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'left',
          tonePoints: [{ frequencyHz: 2000, levelDb: 80, status: 'Could Not Test', masked: false }],
        },
      ],
    })
    expect(audg).not.toBeNull()
    expect(audg?.ears[0]?.tonePoints[0]?.status).toBe('Unrecognized')
    expect(audg?.speechDiscrimination?.[0]?.points[0]?.status).toBe('CouldNotTest')
    expect(audg?.uncomfortableLevel?.[0]?.tonePoints[0]?.status).toBe('CouldNotTest')
    const series = toChartSeries(audg!)
    expect(series[0]?.points[0]?.symbolKind).toBe('status_marker')
    expect(series[0]?.points[0]?.statusLabel).toBe('Unrecognized')
    expect(series[0]?.points[0]?.levelDb).toBeNull()
    expect(hasPlottableAudiogram(audg)).toBe(true)
  })

  it('a status-less point is excluded from scoring', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 25, masked: false },
            { frequencyHz: 1000, levelDb: 30, status: 4, masked: false },
            { frequencyHz: 2000, levelDb: 35, status: 'Normal', masked: false },
          ],
        },
      ],
    })
    expect(audg?.ears[0]?.tonePoints.map((point) => point.status)).toEqual([
      'Unrecognized',
      'Unrecognized',
      'Normal',
    ])
    const points = toChartSeries(audg!)[0]?.points ?? []
    expect(points.map((point) => point.symbolKind)).toEqual([
      'status_marker',
      'status_marker',
      'ac_left_cross',
    ])
    expect(points.map((point) => point.levelDb)).toEqual([null, null, 35])
  })

  it('plots AlwaysResponse as a threshold instead of Unrecognized', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 30, status: 'AlwaysResponse', masked: true },
            { frequencyHz: 1500, levelDb: 30, status: 'NotMeasurable', masked: true },
            { frequencyHz: 2000, levelDb: 30, status: 'CouldNotTest', masked: true },
          ],
        },
      ],
    })!
    const points = toChartSeries(audg)[0]?.points ?? []
    expect(points[0]?.status).toBe('AlwaysResponse')
    expect(points[0]?.symbolKind).toBe('ac_right_triangle')
    expect(points[0]?.levelDb).toBe(30)
    expect(audiogramPointCaption(points[0]!)).toEqual({
      levelText: '30 dB HL',
      statusText: 'Always response',
    })
    expect(points[1]?.statusLabel).toBe('NM')
    expect(points[2]?.statusLabel).toBe('CNT')
  })

  it('opens the chart for a CouldNotTest-only ear', () => {
    const data = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 750, levelDb: 110, status: 'CouldNotTest', masked: false }],
        },
      ],
    }
    expect(hasPlottableAudiogram(data)).toBe(true)
    const series = toChartSeries(parseAudgData(data)!)
    expect(series[0]?.points[0]?.statusLabel).toBe('CNT')
    expect(AUDIOGRAM_STATUS_MARKER_LANE_DB).toBeGreaterThan(90)
    expect(AUDIOGRAM_STATUS_MARKER_LANE_DB).toBeLessThanOrEqual(120)
  })
})
