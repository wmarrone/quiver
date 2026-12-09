import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseAudgData } from '../audg-data.js'
import { AudiogramChart } from '../audiogram-chart.js'
import {
  comfortSeriesFromAudg,
  comfortStatusMarkersFromAudg,
  comfortTransducerCue,
} from '../audiogram-comfort-series.js'
import { ALL_ON_AUDIOGRAM_DISPLAY_KEY } from '../audiogram-display-key.js'
import { installAudiogramResizeObserver } from './installAudiogramResizeObserver.js'

const MULTI_TRANSDUCER_COMFORT_AUDG = parseAudgData({
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      tonePoints: [
        { frequencyHz: 500, levelDb: 25, status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 30, status: 'Normal', masked: false },
      ],
    },
  ],
  mostComfortableLevel: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      hearingInstrumentCondition: 'UnAided',
      tonePoints: [
        { frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: false },
        { frequencyHz: 500, levelDb: 55, status: 'Normal', masked: false },
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'insert',
      hearingInstrumentCondition: 'UnAided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 65, status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 70, status: 'Normal', masked: false },
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'SF',
      transducer: 'sound_field',
      hearingInstrumentCondition: 'Aided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 45, status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 50, status: 'Normal', masked: false },
      ],
    },
  ],
  uncomfortableLevel: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      hearingInstrumentCondition: 'UnAided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 95, status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 105, status: 'NoResponse', masked: false },
      ],
    },
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      hearingInstrumentCondition: 'Aided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 85, status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 90, status: 'Normal', masked: false },
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      tonePoints: [{ frequencyHz: 2000, levelDb: 110, status: 'NoResponse', masked: false }],
    },
    {
      earSide: 'binaural',
      stimulusOutput: 'SF',
      tonePoints: [{ frequencyHz: 4000, levelDb: 100, status: 'NoResponse', masked: false }],
    },
    {
      earSide: 'unknown',
      tonePoints: [{ frequencyHz: 500, levelDb: 95, status: 'Normal', masked: false }],
    },
    {
      earSide: 'unknown',
      tonePoints: [{ frequencyHz: 1000, levelDb: 100, status: 'Normal', masked: false }],
    },
  ],
})!

describe('audiogram comfort series and layer', () => {
  beforeEach(() => {
    installAudiogramResizeObserver()
  })

  it('keeps multiple MCL and UCL sections for the same ear as separate non-zigzagging curves', () => {
    const series = comfortSeriesFromAudg(
      MULTI_TRANSDUCER_COMFORT_AUDG,
      ALL_ON_AUDIOGRAM_DISPLAY_KEY,
    )
    const mclSeries = series.filter((s) => s.glyph === 'M')
    const uclSeries = series.filter((s) => s.glyph === 'U')

    expect(mclSeries).toHaveLength(3)
    expect(new Set(mclSeries.map((s) => s.key)).size).toBe(3)
    expect(mclSeries.map((s) => s.points.map((p) => [p.frequencyHz, p.levelDb]))).toEqual([
      [
        [500, 55],
        [1000, 60],
      ],
      [
        [500, 65],
        [1000, 70],
      ],
      [
        [500, 45],
        [1000, 50],
      ],
    ])

    // Same ear & transducer with different aided/unaided conditions stay separate too.
    const leftUcl = uclSeries.filter((s) => s.earSide === 'left')
    expect(leftUcl).toHaveLength(2)
    expect(leftUcl[0]?.points).toEqual([
      { frequencyHz: 500, levelDb: 95, noResponse: false },
      { frequencyHz: 1000, levelDb: 105, noResponse: true },
    ])
    expect(leftUcl[1]?.points).toEqual([
      { frequencyHz: 500, levelDb: 85, noResponse: false },
      { frequencyHz: 1000, levelDb: 90, noResponse: false },
    ])

    // Unknown ear sections still receive distinct fallback colors.
    const unknownUcl = uclSeries.filter((s) => s.earSide === 'unknown')
    expect(unknownUcl).toHaveLength(2)
    expect(unknownUcl[0]?.color).not.toBe(unknownUcl[1]?.color)
  })

  it('draws separate dashed polylines per section and downward no-response arrows on M/U NR points', () => {
    const { container } = render(<AudiogramChart audg={MULTI_TRANSDUCER_COMFORT_AUDG} />)
    const comfortLayer = container.querySelector('.audiogram-comfort-layer')
    expect(comfortLayer).not.toBeNull()

    const mPolylines = comfortLayer!.querySelectorAll('polyline[data-comfort-glyph="M"]')
    expect(mPolylines).toHaveLength(3)
    // Each polyline connects only its own 2 frequencies rather than zigzagging across 6 merged points.
    for (const polyline of mPolylines) {
      const pairs = (polyline.getAttribute('points') ?? '').trim().split(/\s+/)
      expect(pairs).toHaveLength(2)
    }

    const leftArrows = comfortLayer!.querySelectorAll('line[data-no-response-arrow="left"]')
    const rightArrows = comfortLayer!.querySelectorAll('line[data-no-response-arrow="right"]')
    // Left UCL has 1 NR point; right UCL and binaural UCL each have 1 NR point (drawn down-left).
    expect(leftArrows).toHaveLength(1)
    expect(rightArrows).toHaveLength(2)

    // Turning off "No response" in the legend hides comfort NR arrows and NR points.
    fireEvent.click(screen.getByRole('button', { name: 'No response' }))
    expect(comfortLayer!.querySelectorAll('line[data-no-response-arrow]')).toHaveLength(0)
  })

  it('skips non-threshold comfort statuses (CNT/DNT/NM) and breaks the dashed line across them', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
        },
      ],
      mostComfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 250, levelDb: 50, status: 'Normal', masked: false },
            { frequencyHz: 500, levelDb: 55, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 60, status: 'NotMeasurable', masked: false },
            { frequencyHz: 1500, levelDb: 65, status: 'DidNotTest', masked: false },
            { frequencyHz: 2000, levelDb: 65, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 70, status: 'Normal', masked: false },
            { frequencyHz: 16000, levelDb: 80, status: 'DidNotTest', masked: false },
          ],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 95, status: 'NotMeasurable', masked: false },
            { frequencyHz: 1000, levelDb: 100, status: 'CouldNotTest', masked: false },
          ],
        },
      ],
    })!

    const series = comfortSeriesFromAudg(audg, ALL_ON_AUDIOGRAM_DISPLAY_KEY)
    // All-non-threshold UCL section is dropped; MCL keeps null gap markers for NM/DNT.
    expect(series).toHaveLength(1)
    expect(series[0]?.glyph).toBe('M')
    expect(series[0]?.points).toEqual([
      { frequencyHz: 250, levelDb: 50, noResponse: false },
      { frequencyHz: 500, levelDb: 55, noResponse: false },
      { frequencyHz: 1000, levelDb: null, noResponse: false },
      { frequencyHz: 1500, levelDb: null, noResponse: false },
      { frequencyHz: 2000, levelDb: 65, noResponse: false },
      { frequencyHz: 4000, levelDb: 70, noResponse: false },
      { frequencyHz: 16000, levelDb: null, noResponse: false },
    ])

    const { container } = render(<AudiogramChart audg={audg} />)
    const comfortLayer = container.querySelector('.audiogram-comfort-layer')
    expect(comfortLayer).not.toBeNull()

    // Dashed M polyline splits into two segments (250–500 and 2000–4000), broken across NM/DNT.
    const mPolylines = comfortLayer!.querySelectorAll('polyline[data-comfort-glyph="M"]')
    expect(mPolylines).toHaveLength(2)
    expect((mPolylines[0]?.getAttribute('points') ?? '').trim().split(/\s+/)).toHaveLength(2)
    expect((mPolylines[1]?.getAttribute('points') ?? '').trim().split(/\s+/)).toHaveLength(2)

    // Only the 4 real threshold-status M points render glyphs; NM/DNT placeholder levels are skipped.
    expect(comfortLayer!.querySelectorAll('text')).toHaveLength(4)
    expect(comfortLayer!.querySelector('polyline[data-comfort-glyph="U"]')).toBeNull()

    // Unplotted 16 kHz DNT comfort point does not stretch the x-axis past 8 kHz.
    expect(container.textContent).not.toContain('16k')
  })

  it('splits overlapping right and left M/U glyphs horizontally around the frequency line while leaving non-overlapping marks centered', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 10, status: 'Normal', masked: false }],
        },
      ],
      mostComfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 20, status: 'NoResponse', masked: false },
            { frequencyHz: 2000, levelDb: 25, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 20, status: 'NoResponse', masked: false },
            { frequencyHz: 2000, levelDb: 35, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false }],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 90, status: 'Normal', masked: false }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 90, status: 'Normal', masked: false }],
        },
      ],
    })!

    const { container } = render(<AudiogramChart audg={audg} />)
    const comfortLayer = container.querySelector('.audiogram-comfort-layer')!
    const texts = [...comfortLayer.querySelectorAll('text')]
    const rightMs = texts.filter(
      (t) => t.textContent === 'M' && t.getAttribute('fill') === '#FF0000',
    )
    const leftMs = texts.filter(
      (t) => t.textContent === 'M' && t.getAttribute('fill') === '#0000FF',
    )
    const binauralM = texts.find(
      (t) => t.textContent === 'M' && t.getAttribute('fill') === '#333333',
    )
    expect(rightMs).toHaveLength(3)
    expect(leftMs).toHaveLength(3)
    expect(binauralM).not.toBeUndefined()

    // Overlapping 500 Hz M splits symmetrically around the centered binaural M.
    const center500 = Number(binauralM!.getAttribute('x'))
    expect(Number(rightMs[0]!.getAttribute('x'))).toBeCloseTo(center500 - 6, 3)
    expect(Number(leftMs[0]!.getAttribute('x'))).toBeCloseTo(center500 + 6, 3)

    // Overlapping 1000 Hz M NR arrows also track the split glyph centers.
    const rightNr = comfortLayer.querySelector('line[data-no-response-arrow="right"]')!
    const leftNr = comfortLayer.querySelector('line[data-no-response-arrow="left"]')!
    expect(Number(rightNr.getAttribute('x1'))).toBeCloseTo(Number(rightMs[1]!.getAttribute('x')), 3)
    expect(Number(leftNr.getAttribute('x1'))).toBeCloseTo(Number(leftMs[1]!.getAttribute('x')), 3)
    expect(Number(rightNr.getAttribute('x1'))).toBeLessThan(Number(leftNr.getAttribute('x1')))

    // Non-overlapping 2000 Hz M (different levels) stays centered at the same frequency x.
    expect(Number(rightMs[2]!.getAttribute('x'))).toBeCloseTo(
      Number(leftMs[2]!.getAttribute('x')),
      3,
    )

    // Overlapping 1000 Hz U splits symmetrically too.
    const rightU = texts.find((t) => t.textContent === 'U' && t.getAttribute('fill') === '#FF0000')!
    const leftU = texts.find((t) => t.textContent === 'U' && t.getAttribute('fill') === '#0000FF')!
    expect(Number(leftU.getAttribute('x')) - Number(rightU.getAttribute('x'))).toBeCloseTo(12, 3)
  })

  it('breaks the dashed comfort line across out-of-range and SPL comfort points', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 250, levelDb: 95, status: 'Normal', masked: false },
            { frequencyHz: 500, levelDb: 100, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 135, status: 'Normal', masked: false },
            { frequencyHz: 1500, levelDb: 90, levelUnit: 'spl', status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 105, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 110, status: 'Normal', masked: false },
          ],
        },
      ],
    })!

    const series = comfortSeriesFromAudg(audg, ALL_ON_AUDIOGRAM_DISPLAY_KEY)
    expect(series).toHaveLength(1)
    expect(series[0]?.points).toEqual([
      { frequencyHz: 250, levelDb: 95, noResponse: false },
      { frequencyHz: 500, levelDb: 100, noResponse: false },
      { frequencyHz: 1000, levelDb: null, noResponse: false },
      { frequencyHz: 1500, levelDb: null, noResponse: false },
      { frequencyHz: 2000, levelDb: 105, noResponse: false },
      { frequencyHz: 4000, levelDb: 110, noResponse: false },
    ])

    const { container } = render(<AudiogramChart audg={audg} />)
    const comfortLayer = container.querySelector('.audiogram-comfort-layer')!
    const uPolylines = comfortLayer.querySelectorAll('polyline[data-comfort-glyph="U"]')
    expect(uPolylines).toHaveLength(2)
    expect((uPolylines[0]?.getAttribute('points') ?? '').trim().split(/\s+/)).toHaveLength(2)
    expect((uPolylines[1]?.getAttribute('points') ?? '').trim().split(/\s+/)).toHaveLength(2)
    expect(comfortLayer.querySelectorAll('text')).toHaveLength(4)
  })

  it('draws masked frames, transducer cues when multiple transducers coexist, aided A cues, overlapping dash offsets, and comfort status markers', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 10, status: 'Normal', masked: false }],
        },
      ],
      mostComfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'UnAided',
          tonePoints: [
            { frequencyHz: 500, levelDb: 50, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 50, status: 'Normal', masked: true },
            { frequencyHz: 8000, levelDb: 50, status: 'DidNotTest', masked: false },
          ],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          hearingInstrumentCondition: 'Aided1',
          tonePoints: [
            { frequencyHz: 500, levelDb: 50, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 50, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'BC',
          transducer: 'bone',
          tonePoints: [{ frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: false }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          tonePoints: [{ frequencyHz: 1000, levelDb: 45, status: 'Normal', masked: false }],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'unknown',
          tonePoints: [
            { frequencyHz: 0, levelDb: 90, status: 'DidNotTest', masked: false },
            { frequencyHz: 4000, levelDb: 90, status: 'NotMeasurable', masked: false },
          ],
        },
      ],
    })!

    const series = comfortSeriesFromAudg(audg, ALL_ON_AUDIOGRAM_DISPLAY_KEY)
    expect(series.map(comfortTransducerCue)).toEqual(['H', 'I', 'B', 'S'])
    expect(
      comfortTransducerCue({
        key: 'M-unknown-0',
        glyph: 'M',
        color: '#000',
        earSide: 'unknown',
        points: [],
      }),
    ).toBeNull()

    const statusMarkers = comfortStatusMarkersFromAudg(audg, ALL_ON_AUDIOGRAM_DISPLAY_KEY)
    expect(statusMarkers).toHaveLength(2)
    expect(statusMarkers[0]).toMatchObject({
      frequencyHz: 8000,
      earSide: 'right',
      curveTag: 'MCL',
      statusLabel: 'DNT',
    })
    expect(statusMarkers[1]).toMatchObject({
      frequencyHz: 4000,
      earSide: 'unknown',
      curveTag: 'UCL',
      statusLabel: 'NM',
    })
    expect(
      comfortStatusMarkersFromAudg(audg, { ...ALL_ON_AUDIOGRAM_DISPLAY_KEY, statusMarkers: false }),
    ).toEqual([])

    const { container } = render(<AudiogramChart audg={audg} />)
    const comfortLayer = container.querySelector('.audiogram-comfort-layer')!
    expect(comfortLayer.querySelectorAll('rect[data-comfort-masked="true"]')).toHaveLength(1)
    expect(comfortLayer.querySelector('[data-comfort-transducer="H"]')).not.toBeNull()
    expect(comfortLayer.querySelector('[data-comfort-transducer="I"]')).not.toBeNull()
    expect(comfortLayer.querySelector('[data-comfort-transducer="B"]')).not.toBeNull()
    expect(comfortLayer.querySelector('[data-comfort-transducer="S"]')).not.toBeNull()
    expect(comfortLayer.querySelector('[data-comfort-aided="true"]')?.textContent).toBe('A')

    const leftPolyline = [
      ...comfortLayer.querySelectorAll('polyline[data-comfort-glyph="M"]'),
    ].find((line) => line.getAttribute('stroke') === '#0000FF')
    expect(leftPolyline?.getAttribute('stroke-dashoffset')).toBe('3.5')
  })
})
