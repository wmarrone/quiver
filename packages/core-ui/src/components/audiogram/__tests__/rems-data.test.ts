import { describe, expect, it } from 'vitest'

import { remSeriesFromEarFreqMaps, toRemChartSeries } from '../rems-data.js'

describe('remSeriesFromEarFreqMaps', () => {
  it('marks target series as dashed and renders them after actual curves', () => {
    const series = remSeriesFromEarFreqMaps({
      targetRem: {
        left: { '500': 70, '1000': 72 },
        right: { '500': 68 },
      },
      actualRem: {
        left: { '500': 69, '1000': 71 },
        right: { '500': 67 },
      },
    })

    expect(series.map((s) => s.kind)).toEqual(['aided', 'target', 'aided', 'target'])
    expect(series.filter((s) => s.kind === 'target').every((s) => s.lineStyle === 'dashed')).toBe(
      true,
    )
    expect(series.filter((s) => s.kind === 'aided').every((s) => s.lineStyle === 'solid')).toBe(
      true,
    )
  })
})

describe('toRemChartSeries', () => {
  it('renders target curves after actual curves', () => {
    const series = toRemChartSeries({
      noahStandardVersion: '1.0',
      earSide: 'left',
      targets: [{ frequencyHz: 500, levelDb: 70 }],
      curves: [
        {
          kind: 'aided',
          points: [{ frequencyHz: 500, levelDb: 69 }],
        },
      ],
    })

    expect(series.map((s) => s.kind)).toEqual(['aided', 'target'])
    expect(series[1]?.lineStyle).toBe('dashed')
  })
})
