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
      targetRemUnit: 'spl',
      signalLevelDbSpl: 65,
    })

    expect(series.map((s) => s.kind)).toEqual(['aided', 'target', 'aided', 'target'])
    expect(series.filter((s) => s.kind === 'target').every((s) => s.lineStyle === 'dashed')).toBe(
      true,
    )
    expect(series.filter((s) => s.kind === 'aided').every((s) => s.lineStyle === 'solid')).toBe(
      true,
    )
    expect(series[0]?.label).toContain('65 dB SPL')
    expect(series[1]?.label).toContain('Target SPL')
    expect(series[1]?.valueUnit).toBe('spl')
  })

  it('labels gain-mode targets on the gain axis unit', () => {
    const series = remSeriesFromEarFreqMaps({
      targetRem: { left: { '1000': 13.9 }, right: {} },
      actualRem: { left: { '1000': 54.4 }, right: {} },
      targetRemUnit: 'gain',
      signalLevelDbSpl: 65,
    })
    const target = series.find((s) => s.kind === 'target')
    expect(target?.valueUnit).toBe('gain')
    expect(target?.label).toContain('Target REIG')
  })
})

describe('toRemChartSeries', () => {
  it('renders target SPL curves after actual curves', () => {
    const series = toRemChartSeries({
      noahStandardVersion: '500',
      earSide: 'left',
      targetSpl: [{ frequencyHz: 500, levelDb: 70 }],
      targetMode: 'spl',
      signalLevelDbSpl: 65,
      curves: [
        {
          kind: 'aided',
          signalLevelDbSpl: 65,
          points: [{ frequencyHz: 500, levelDb: 69 }],
        },
      ],
    })

    expect(series.map((s) => s.kind)).toEqual(['aided', 'target'])
    expect(series[1]?.lineStyle).toBe('dashed')
    expect(series[1]?.valueUnit).toBe('spl')
    expect(series[0]?.label).toContain('65 dB SPL')
  })

  it('renders gain targets when SPL target is unavailable', () => {
    const series = toRemChartSeries({
      noahStandardVersion: '500',
      earSide: 'left',
      targetGains: [{ frequencyHz: 1000, levelDb: 21 }],
      targetMode: 'gain',
      curves: [],
    })

    expect(series).toHaveLength(1)
    expect(series[0]?.valueUnit).toBe('gain')
    expect(series[0]?.label).toContain('Target REIG')
  })
})
