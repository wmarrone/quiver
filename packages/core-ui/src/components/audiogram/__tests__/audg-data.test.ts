import { describe, expect, it } from 'vitest'
import { isAcScoringEar } from '@quiver/types'
import {
  AUDIOGRAM_CLINICAL_ASPECT_RATIO,
  AUDIOGRAM_DB_HL_DOMAIN,
  AUDIOGRAM_DB_HL_TICKS,
  AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ,
  AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ,
  AUDIOGRAM_FREQUENCY_TICKS_HZ,
  audiogramDbHlAxisTicks,
  audiogramFrequencyAxisConfig,
  audiogramFrequencyAxisTicks,
  clampAudiogramDbHl,
  earDisplayLabel,
  formatAudiogramFrequencyTick,
  formatFrequencyHz,
  frequencyTickValues,
  hasPlottableAudiogram,
  isNoResponseStatus,
  parseAudgData,
  resolvePointSymbol,
  toChartSeries,
  withheldLevelNote,
  withheldSplRows,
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
    expect(parseAudgData(null)).toBeNull()
    expect(parseAudgData({ noahStandardVersion: '500', ears: [null] })).toBeNull()
    expect(hasPlottableAudiogram(null)).toBe(false)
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
    expect(series[0]?.points[0]?.symbolKind).toBe('ac_right_circle')
    expect(series[1]?.points[0]?.symbolKind).toBe('bc_left_bracket')
  })

  it('toChartSeries sorts by frequency and labels unknown ears with ANSI hints', () => {
    const series = toChartSeries(parseAudgData(SYNTHETIC_AUDG)!)
    expect(series).toHaveLength(2)
    expect(series[0]?.label).toBe('Ear 1')
    expect(series[1]?.label).toBe('Ear 2')
    expect(series[0]?.points.map((p) => p.frequencyHz)).toEqual([250, 500, 2000])
    expect(series[0]?.color).toBe('#0000FF')
    expect(series[0]?.points[0]?.symbolKind).toBe('unknown_cross')
    expect(series[1]?.color).toBe('#FF0000')
    expect(series[1]?.points[0]?.symbolKind).toBe('unknown_circle')

    const withBlank = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'unknown',
          tonePoints: [{ frequencyHz: 0, levelDb: 10, status: 'Normal', masked: false }],
        },
        {
          earSide: 'unknown',
          tonePoints: [{ frequencyHz: 250, levelDb: 20, status: 'Normal', masked: false }],
        },
        {
          earSide: 'unknown',
          tonePoints: [{ frequencyHz: 500, levelDb: 30, status: 'Normal', masked: false }],
        },
        {
          earSide: 'unknown',
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
      ],
    })
    const plotted = toChartSeries(withBlank!)
    expect(plotted).toHaveLength(3)
    expect(plotted[2]?.color).toBe('#333333')
    expect(plotted[2]?.points[0]?.symbolKind).toBe('unknown_circle')
  })

  it('resolvePointSymbol maps ANSI AC and masked variants', () => {
    expect(resolvePointSymbol({ earSide: 'right', stimulusOutput: 'AC', masked: false })).toBe(
      'ac_right_circle',
    )
    expect(resolvePointSymbol({ earSide: 'right', stimulusOutput: 'AC', masked: true })).toBe(
      'ac_right_triangle',
    )
    expect(resolvePointSymbol({ earSide: 'left', stimulusOutput: 'AC', masked: false })).toBe(
      'ac_left_cross',
    )
    expect(resolvePointSymbol({ earSide: 'left', stimulusOutput: 'AC', masked: true })).toBe(
      'ac_left_square',
    )
    expect(resolvePointSymbol({ earSide: 'right', stimulusOutput: 'BC', masked: false })).toBe(
      'bc_right_bracket',
    )
    expect(resolvePointSymbol({ earSide: 'left', stimulusOutput: 'BC', masked: true })).toBe(
      'bc_left_bracket_masked',
    )
    expect(resolvePointSymbol({ earSide: 'right', stimulusOutput: 'BC', masked: true })).toBe(
      'bc_right_bracket_masked',
    )
    expect(resolvePointSymbol({ earSide: 'unknown', stimulusOutput: 'OTHER', masked: true })).toBe(
      'unknown_square',
    )
    expect(resolvePointSymbol({ earSide: 'unknown', stimulusOutput: 'OTHER', masked: false })).toBe(
      'unknown_circle',
    )
    expect(resolvePointSymbol({ earSide: 'right', stimulusOutput: 'SF', masked: false })).toBe('sf')
    expect(resolvePointSymbol({ earSide: 'right', stimulusOutput: 'SF', masked: true })).toBe(
      'sf_masked',
    )
    expect(
      resolvePointSymbol({ earSide: 'right', stimulusOutput: 'SF', masked: false, aided: true }),
    ).toBe('sf_aided')
    expect(
      resolvePointSymbol({ earSide: 'left', stimulusOutput: 'SF', masked: true, aided: true }),
    ).toBe('sf_aided_masked')
    expect(resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'AC', masked: false })).toBe(
      'binaural',
    )
    expect(resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'AC', masked: true })).toBe(
      'binaural_masked',
    )
    expect(resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'BC', masked: false })).toBe(
      'binaural_bc',
    )
    expect(resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'BC', masked: true })).toBe(
      'binaural_bc_masked',
    )
    expect(resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'SF', masked: false })).toBe(
      'binaural_sf',
    )
    expect(resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'SF', masked: true })).toBe(
      'binaural_sf_masked',
    )
    expect(
      resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'SF', masked: false, aided: true }),
    ).toBe('binaural_sf_aided')
    expect(
      resolvePointSymbol({ earSide: 'binaural', stimulusOutput: 'SF', masked: true, aided: true }),
    ).toBe('binaural_sf_aided_masked')
  })

  it('detects no-response status on points', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          tonePoints: [{ frequencyHz: 1000, levelDb: 90, status: 'NoResponse', masked: false }],
        },
      ],
    })
    const series = toChartSeries(audg!)
    expect(isNoResponseStatus('NoResponse')).toBe(true)
    expect(series[0]?.points[0]?.noResponse).toBe(true)
  })

  it('draws the no-response arrow for the exact word and a status marker for a longer string', () => {
    expect(isNoResponseStatus('VendorNoResponseX')).toBe(true)
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, status: 'VendorNoResponseX', masked: false },
            { frequencyHz: 2000, levelDb: 50, status: 'No Response', masked: false },
          ],
        },
      ],
    })
    const points = toChartSeries(audg!)[0]?.points ?? []
    const longer = points.find((point) => point.frequencyHz === 1000)
    const exact = points.find((point) => point.frequencyHz === 2000)
    expect(longer?.status).toBe('Unrecognized')
    expect(longer?.symbolKind).toBe('status_marker')
    expect(longer?.noResponse).toBe(false)
    expect(exact?.status).toBe('NoResponse')
    expect(exact?.noResponse).toBe(true)
    expect(exact?.symbolKind).not.toBe('status_marker')
  })

  it('exposes standard axis scales and clinical aspect ratio', () => {
    expect(audiogramFrequencyAxisTicks()).toEqual([...AUDIOGRAM_FREQUENCY_TICKS_HZ])
    expect(AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ).toEqual([750, 1500, 3000, 6000])
    expect(audiogramDbHlAxisTicks()).toEqual([...AUDIOGRAM_DB_HL_TICKS])
    expect(audiogramDbHlAxisTicks()[0]).toBe(-10)
    expect(audiogramDbHlAxisTicks().at(-1)).toBe(120)
    expect(AUDIOGRAM_DB_HL_DOMAIN).toEqual([-10, 120])
    expect(AUDIOGRAM_CLINICAL_ASPECT_RATIO).toBe('120/130')
  })

  it('extends the frequency axis dynamically above 8 kHz while keeping standard records at 8 kHz', () => {
    expect(audiogramFrequencyAxisConfig()).toEqual({
      domain: [125, 8000],
      ticks: [...AUDIOGRAM_FREQUENCY_TICKS_HZ],
      octaveTicks: [...AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ],
      interOctaveTicks: [...AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ],
    })
    expect(audiogramFrequencyAxisConfig(8000).domain).toEqual([125, 8000])
    expect(audiogramFrequencyAxisConfig(Number.NaN).domain).toEqual([125, 8000])

    const ehf16k = audiogramFrequencyAxisConfig(12500)
    expect(ehf16k.domain).toEqual([125, 16000])
    expect(ehf16k.ticks).toEqual([...AUDIOGRAM_FREQUENCY_TICKS_HZ, 12000, 16000])
    expect(ehf16k.octaveTicks).toEqual([...AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ, 16000])
    expect(ehf16k.interOctaveTicks).toEqual([...AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ, 12000])
    expect(audiogramFrequencyAxisTicks(16000)).toEqual(ehf16k.ticks)

    const ehf20k = audiogramFrequencyAxisConfig(18000)
    expect(ehf20k.domain).toEqual([125, 20000])
    expect(ehf20k.ticks).toEqual([...AUDIOGRAM_FREQUENCY_TICKS_HZ, 12000, 16000, 20000])
    expect(ehf20k.octaveTicks).toEqual([...AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ, 16000, 20000])

    const ehfAbove20k = audiogramFrequencyAxisConfig(21500)
    expect(ehfAbove20k.domain).toEqual([125, 20000])
    expect(ehfAbove20k.ticks.at(-1)).toBe(20000)

    const ehfOutlier = audiogramFrequencyAxisConfig(1_000_000)
    expect(ehfOutlier.domain).toEqual([125, 20000])
    expect(ehfOutlier.ticks.at(-1)).toBe(20000)

    expect(formatAudiogramFrequencyTick(8000)).toBe('8000')
    expect(formatAudiogramFrequencyTick(12000)).toBe('12k')
    expect(formatAudiogramFrequencyTick(16000)).toBe('16k')
    expect(formatAudiogramFrequencyTick(20000)).toBe('20k')
    expect(formatAudiogramFrequencyTick(12500)).toBe('12500')
  })

  it('clampAudiogramDbHl keeps speech overlay within plot range', () => {
    expect(clampAudiogramDbHl(-17)).toBe(-10)
    expect(clampAudiogramDbHl(130)).toBe(120)
    expect(clampAudiogramDbHl(25)).toBe(25)
  })

  it('draws OTHER with an unknown symbol, not an air-conduction mark', () => {
    expect(
      resolvePointSymbol({
        earSide: 'left',
        stimulusOutput: 'OTHER',
        masked: false,
      }),
    ).toBe('unknown_cross')
  })

  it('earDisplayLabel maps left and right', () => {
    expect(earDisplayLabel('left', 0)).toBe('Left')
    expect(earDisplayLabel('right', 1)).toBe('Right')
    expect(earDisplayLabel('unknown', 2)).toBe('Ear 3')
    expect(earDisplayLabel('left', 0, 'AC', 'headphone')).toBe('Left AC, headphone')
    expect(earDisplayLabel('left', 0, 'AC', 'insert')).toBe('Left AC, insert')
    expect(earDisplayLabel('left', 0, 'SF')).toBe('Left SF')
    expect(earDisplayLabel('binaural', 0, 'AC')).toBe('Binaural')
    expect(
      earDisplayLabel('binaural', 0, 'AC', 'headphone', undefined, {
        includeBinauralConduction: true,
      }),
    ).toBe('Binaural AC, headphone')
    expect(
      earDisplayLabel('binaural', 0, 'BC', 'bone', undefined, {
        includeBinauralConduction: true,
      }),
    ).toBe('Binaural BC')
    expect(
      earDisplayLabel('binaural', 0, 'SF', 'sound_field', 'Aided', {
        includeBinauralConduction: true,
      }),
    ).toBe('Binaural SF (aided)')
    expect(
      earDisplayLabel('binaural', 0, undefined, undefined, undefined, {
        includeBinauralConduction: true,
      }),
    ).toBe('Binaural')
    expect(earDisplayLabel('left', 0, 'OTHER')).toBe('Left')
    expect(earDisplayLabel('left', 0, 'OTHER')).not.toContain('OTHER')
  })

  it('accepts SF, binaural, and an unknown stimulus without scoring OTHER as AC', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'NotAClass',
          tonePoints: [{ frequencyHz: 2000, levelDb: 40, status: 'Normal', masked: false }],
        },
        {
          earSide: 'sideways',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 500, levelDb: 15, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(audg?.ears[0]?.stimulusOutput).toBe('SF')
    expect(audg?.ears[1]?.earSide).toBe('binaural')
    expect(audg?.ears[2]?.stimulusOutput).toBe('OTHER')
    expect(audg?.ears[3]?.earSide).toBe('unknown')
    expect(isAcScoringEar(audg!.ears[2]!)).toBe(false)
    expect(isAcScoringEar(audg!.ears[1]!)).toBe(false)
    expect(isAcScoringEar(audg!.ears[0]!)).toBe(false)
    const series = toChartSeries(audg!)
    expect(series.find((s) => s.stimulusOutput === 'OTHER')?.points[0]?.symbolKind).toBe(
      'unknown_cross',
    )
    expect(series.find((s) => s.stimulusOutput === 'SF')?.points[0]?.symbolKind).toBe('sf')
    expect(series.find((s) => s.earSide === 'binaural')?.points[0]?.symbolKind).toBe('binaural')
    expect(series.find((s) => s.earSide === 'binaural')?.label).toBe('Binaural AC')
    expect(formatFrequencyHz(1000)).toBe('1000')
    expect(frequencyTickValues(series)).toEqual(audiogramFrequencyAxisTicks())
    for (const seriesRow of series) {
      expect(seriesRow.label.includes('OTHER')).toBe(false)
      if (seriesRow.stimulusOutput === 'OTHER') {
        expect(seriesRow.points.every((p) => !p.symbolKind.startsWith('ac_'))).toBe(true)
      }
    }
  })

  it('SPL is never drawn as HL, and a contradictory conditions bag does not override levelUnit', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          conditions: { StimulusdBWeighting: 'HL' },
          tonePoints: [
            { frequencyHz: 1000, levelDb: 55, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 40, levelUnit: 'hl', status: 'Normal', masked: false },
            { frequencyHz: 0, levelDb: 10, levelUnit: 'spl', status: 'Normal', masked: false },
          ],
        },
      ],
    })
    const series = toChartSeries(audg!)
    expect(series).toHaveLength(1)
    expect(series[0]?.points.map((p) => p.frequencyHz)).toEqual([2000])
    expect(series[0]?.points[0]?.levelDb).toBe(40)
    expect(series[0]?.points.some((p) => p.levelDb === 55)).toBe(false)
    expect(withheldLevelNote(audg!)).toBe('1 point withheld (dB SPL).')
    expect(withheldSplRows(audg!)).toEqual([{ label: 'Left AC', frequencyHz: 1000, levelDb: 55 }])
  })

  it('treats a missing levelUnit as hearing level when SPL is only in the conditions bag', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          conditions: { StimulusdBWeighting: 'SPL' },
          tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(audg?.ears[0]?.tonePoints[0]?.levelUnit).toBeUndefined()
    expect(toChartSeries(audg!)[0]?.points[0]?.levelDb).toBe(40)
    expect(withheldLevelNote(audg!)).toBeNull()
    expect(hasPlottableAudiogram(audg)).toBe(true)
  })

  it('labels an unrecognised level unit and leaves it off the HL series', () => {
    const payload = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 30, levelUnit: 'HLX', status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 35, levelUnit: 'SPLHL', status: 'Normal', masked: false },
          ],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'left',
          tonePoints: [
            { frequencyHz: 500, levelDb: 90, levelUnit: null, status: 'Normal', masked: false },
          ],
        },
      ],
    }
    const audg = parseAudgData(payload)
    expect(audg?.ears[0]?.tonePoints.map((p) => p.levelUnit)).toEqual(['unknown', 'unknown'])
    expect(audg?.uncomfortableLevel?.[0]?.tonePoints[0]?.levelUnit).toBe('unknown')
    expect(toChartSeries(audg!)).toEqual([])
    expect(hasPlottableAudiogram(payload)).toBe(true)
    expect(withheldLevelNote(audg!)).toBe('2 points withheld (level unit not recognised).')
    expect(withheldSplRows(audg!)).toEqual([])
  })

  it('counts SPL and unrecognised points in one caption', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 20, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 25, levelUnit: 'spl', status: 'Normal', masked: false },
            {
              frequencyHz: 2000,
              levelDb: 30,
              levelUnit: 'unknown',
              status: 'Normal',
              masked: false,
            },
          ],
        },
      ],
    })
    expect(withheldLevelNote(audg!)).toBe(
      '2 points withheld (dB SPL). 1 point withheld (level unit not recognised).',
    )
    expect(hasPlottableAudiogram(audg)).toBe(false)
  })

  it('retains weber and additionalMasking and leaves the chart series on ears', () => {
    const earsOnly = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
        },
      ],
    }
    const legacy = parseAudgData(earsOnly)
    expect(legacy?.weber).toBeUndefined()
    expect(legacy?.additionalMasking).toBeUndefined()

    const audg = parseAudgData({
      ...earsOnly,
      weber: {
        earSide: 'left',
        transducer: 'speaker',
        points: [
          { frequencyHz: 500, lateralization: 'Leftish' },
          { frequencyHz: 1000, lateralization: 'midline' },
          { frequencyHz: 2000 },
        ],
      },
      additionalMasking: [
        {
          frequencyHz: 1000,
          maskingLevelDb: 40,
          earSide: 'sideways',
          stimulusOutput: 'NotAClass',
          transducer: 'loudspeaker',
        },
        { frequencyHz: 2000, maskingLevelDb: 30, earSide: 'right', stimulusOutput: 'BC' },
      ],
    })
    expect(audg?.weber?.earSide).toBe('binaural')
    expect(audg?.weber?.transducer).toBeUndefined()
    expect(audg?.weber?.points.map((point) => point.lateralization)).toEqual([
      'unknown',
      'midline',
      'unknown',
    ])
    expect(audg?.additionalMasking?.[0]).toMatchObject({
      frequencyHz: 1000,
      maskingLevelDb: 40,
      earSide: 'unknown',
      stimulusOutput: 'OTHER',
    })
    expect(audg?.additionalMasking?.[0]?.transducer).toBeUndefined()
    expect(audg?.additionalMasking?.[1]?.earSide).toBe('right')
    expect(audg?.additionalMasking?.[1]?.stimulusOutput).toBe('BC')
    expect(toChartSeries(audg!)).toEqual(toChartSeries(legacy!))
    expect(isAcScoringEar(audg!.additionalMasking![0]!)).toBe(false)

    const kept = parseAudgData({
      ...earsOnly,
      weber: {
        earSide: 'binaural',
        transducer: 'bone',
        points: [{ frequencyHz: 500, lateralization: 'left' }],
      },
      additionalMasking: [
        {
          frequencyHz: 750,
          maskingLevelDb: 20,
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
        },
      ],
    })
    expect(kept?.weber?.transducer).toBe('bone')
    expect(kept?.weber?.points[0]?.lateralization).toBe('left')
    expect(kept?.additionalMasking?.[0]?.transducer).toBe('headphone')
  })

  it('does not parse a weber or additionalMasking value of the wrong shape', () => {
    const ears = [
      {
        earSide: 'right',
        stimulusOutput: 'AC',
        tonePoints: [{ frequencyHz: 500, levelDb: 15, status: 'Normal', masked: false }],
      },
    ]
    expect(
      parseAudgData({
        noahStandardVersion: '500',
        ears,
        weber: 'not-a-weber',
      }),
    ).toBeNull()
    expect(
      parseAudgData({
        noahStandardVersion: '500',
        ears,
        additionalMasking: { frequencyHz: 500, maskingLevelDb: 10 },
      }),
    ).toBeNull()
    expect(
      parseAudgData({
        noahStandardVersion: '500',
        ears,
        weber: { earSide: 'binaural', points: ['not-a-point'] },
      }),
    ).toBeNull()
    expect(
      parseAudgData({
        noahStandardVersion: '500',
        ears,
        additionalMasking: ['not-a-point'],
      }),
    ).toBeNull()
    expect(
      parseAudgData({
        noahStandardVersion: '500',
        ears,
        weber: { earSide: 'binaural', transducer: 'bone' },
      }),
    ).toBeNull()
  })

  it('splits unaided and aided series by hearingInstrumentCondition', () => {
    const parsed = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'Unaided',
          tonePoints: [{ frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          hearingInstrumentCondition: 'Aided',
          tonePoints: [{ frequencyHz: 1000, levelDb: 62, status: 'Normal', masked: false }],
        },
      ],
    })!

    expect(earDisplayLabel('binaural', 0, 'SF', 'sound_field', 'Aided')).toBe('Binaural (aided)')
    expect(earDisplayLabel('left', 0, undefined, undefined, 'Aided')).toBe('Left (aided)')

    const unaided = toChartSeries(parsed, { condition: 'unaided' })
    const aided = toChartSeries(parsed, { condition: 'aided' })
    const all = toChartSeries(parsed, { condition: 'all' })

    expect(unaided).toHaveLength(1)
    expect(unaided[0]?.points[0]?.levelDb).toBe(41)
    expect(unaided[0]?.label).toBe('Left AC, headphone')

    expect(aided).toHaveLength(1)
    expect(aided[0]?.points[0]?.levelDb).toBe(62)
    expect(aided[0]?.label).toBe('Left AC, insert (aided)')

    expect(all).toHaveLength(2)
  })

  it('QVR-67-AC2: omitted comfort keys still parse and present keys are kept', () => {
    const legacy = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
        },
      ],
    })
    expect(legacy?.mostComfortableLevel).toBeUndefined()
    expect(legacy?.speechMostComfortableLevel).toBeUndefined()
    expect(legacy?.speechUncomfortableLevel).toBeUndefined()
    expect(legacy?.ears[0]?.tonePoints[0]?.levelDb).toBe(25)

    const kept = parseAudgData({
      noahStandardVersion: '500',
      ears: [],
      mostComfortableLevel: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 40, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 'not-a-level', status: 'CouldNotTest', masked: false },
            { frequencyHz: 2000, levelDb: 'not-a-level', status: 'Normal', masked: false },
          ],
        },
      ],
      speechMostComfortableLevel: [
        {
          earSide: 'right',
          points: [
            { stimulusLevelDb: 'bad', scorePercent: 80, status: 'Heard', maskingLevelDb: 'x' },
          ],
        },
      ],
      speechUncomfortableLevel: [
        { earSide: 'left', points: [{ stimulusLevelDb: 90, maskingLevelDb: 20 }] },
      ],
    })
    expect(kept?.mostComfortableLevel?.[0]?.tonePoints).toEqual([
      { frequencyHz: 500, levelDb: 40, status: 'Normal', masked: false },
      { frequencyHz: 1000, status: 'CouldNotTest', masked: false },
    ])
    expect(kept?.speechMostComfortableLevel?.[0]?.points[0]).toEqual({
      scorePercent: 80,
      status: 'Heard',
    })
    expect(kept?.speechUncomfortableLevel?.[0]?.points[0]?.maskingLevelDb).toBe(20)
    expect(kept?.speechUncomfortableLevel?.[0]?.points[0]?.stimulusLevelDb).toBe(90)
  })

  it('tolerates valid and malformed Format 502 nested additionalMaskingPoint on tone and speech points', () => {
    const parsed = parseAudgData({
      noahStandardVersion: '502',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            {
              frequencyHz: 1000,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: { levelDb: 30, maskingLevelDb: 40, status: 'AlwaysResponse' },
            },
            {
              frequencyHz: 1500,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: { levelDb: 'bad', status: 'Normal' },
            },
            {
              frequencyHz: 2000,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: 'invalid',
            },
          ],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          points: [
            {
              stimulusLevelDb: 50,
              scorePercent: 100,
              additionalMaskingPoint: { stimulusLevelDb: 60, maskingLevelDb: 'bad' },
            },
            {
              stimulusLevelDb: 55,
              scorePercent: 100,
              additionalMaskingPoint: 'invalid',
            },
          ],
        },
      ],
    })
    expect(parsed?.ears[0]?.tonePoints[0]?.additionalMaskingPoint).toEqual({
      levelDb: 30,
      maskingLevelDb: 40,
      status: 'AlwaysResponse',
    })
    expect(parsed?.ears[0]?.tonePoints[1]?.additionalMaskingPoint).toBeUndefined()
    expect(parsed?.ears[0]?.tonePoints[2]?.additionalMaskingPoint).toBeUndefined()
    expect(parsed?.speechDiscrimination?.[0]?.points[0]?.additionalMaskingPoint).toEqual({
      stimulusLevelDb: 60,
    })
    expect(parsed?.speechDiscrimination?.[0]?.points[1]?.additionalMaskingPoint).toBeUndefined()
  })
})

describe('retained comfort speech and Weber', () => {
  const point = { frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false }
  const speech = { earSide: 'left' as const, points: [{ stimulusLevelDb: 40 }] }

  it('is true for each retained collection on its own and false when those collections are empty', () => {
    expect(hasPlottableAudiogram({ noahStandardVersion: '500', ears: [] })).toBe(false)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        uncomfortableLevel: [{ earSide: 'left', tonePoints: [] }],
        mostComfortableLevel: [{ earSide: 'left', tonePoints: [point] }],
      }),
    ).toBe(true)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        speechDiscrimination: [{ earSide: 'left', points: [] }, speech],
      }),
    ).toBe(true)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        speechReception: [speech],
      }),
    ).toBe(true)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        speechMostComfortableLevel: [speech],
      }),
    ).toBe(true)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        speechUncomfortableLevel: [speech],
      }),
    ).toBe(true)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        weber: { earSide: 'binaural', points: [{ frequencyHz: 1000, lateralization: 'midline' }] },
      }),
    ).toBe(true)
    expect(
      hasPlottableAudiogram({
        noahStandardVersion: '500',
        ears: [],
        weber: { earSide: 'binaural', points: [] },
      }),
    ).toBe(false)
  })
})
