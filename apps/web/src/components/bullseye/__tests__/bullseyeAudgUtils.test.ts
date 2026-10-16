import { isAcScoringEar } from '@quiver/types'
import { parseAudgData, toChartSeries } from '@quiver/core-ui/components/audiogram'
import { describe, expect, it } from 'vitest'
import { buildAudgFromEarFreqMap } from '../bullseyeAudgUtils'

describe('buildAudgFromEarFreqMap', () => {
  it('builds no ears from an empty map', () => {
    const built = buildAudgFromEarFreqMap({ left: {}, right: {} }) as { ears: unknown[] }
    expect(built.ears).toEqual([])
  })

  it('keeps the simulator map on air conduction for left and right only', () => {
    const built = buildAudgFromEarFreqMap({
      left: { '1000': 30 },
      right: {},
    }) as {
      ears: Array<{ earSide: string; stimulusOutput: string }>
    }
    expect(built.ears).toEqual([
      { earSide: 'left', stimulusOutput: 'AC', tonePoints: expect.any(Array) },
    ])
    expect(isAcScoringEar(built.ears[0]!)).toBe(true)
  })
})

describe('web tolerant audiogram parse', () => {
  it('turns an unknown stimulus into OTHER that does not score or use an AC symbol', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'NotAClass',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(audg?.ears[0]?.stimulusOutput).toBe('OTHER')
    expect(isAcScoringEar(audg!.ears[0]!)).toBe(false)
    const series = toChartSeries(audg!)
    expect(series[0]?.points[0]?.symbolKind.startsWith('ac_')).toBe(false)
    expect(series[0]?.label.includes('OTHER')).toBe(false)
  })
})
