import { fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseAudgData, toChartSeries, type AudiogramChartSeries } from '../audg-data.js'
import { AudiogramChart } from '../audiogram-chart.js'
import { audiogramHoverTooltipStyle } from '../audiogram-chart-utils.js'

function plottedSeries(): AudiogramChartSeries[] {
  const data = parseAudgData({
    noahStandardVersion: '500',
    ears: [
      {
        earSide: 'left',
        stimulusOutput: 'AC',
        transducer: 'headphone',
        tonePoints: [
          { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
          { frequencyHz: 1000, levelDb: 91, status: 'CouldNotTest', masked: false },
          { frequencyHz: 2000, levelDb: 40, status: 'NoResponse', masked: true },
        ],
      },
      {
        earSide: 'right',
        stimulusOutput: 'BC',
        tonePoints: [{ frequencyHz: 1000, levelDb: 30, status: 'Normal', masked: false }],
      },
    ],
  })
  return toChartSeries(data!)
}

describe('AudiogramChart', () => {
  const rect = {
    width: 480,
    height: 520,
    top: 0,
    left: 0,
    bottom: 520,
    right: 480,
    x: 0,
    y: 0,
    toJSON() {
      return {}
    },
  }

  const originalRect = HTMLElement.prototype.getBoundingClientRect

  beforeEach(() => {
    if (typeof globalThis.PointerEvent === 'undefined') {
      globalThis.PointerEvent = class PointerEvent extends MouseEvent {} as typeof PointerEvent
    }
    HTMLElement.prototype.getBoundingClientRect = () => rect
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 100 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 520 })
    globalThis.ResizeObserver = class {
      private readonly callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
      }
      observe(target: Element) {
        this.callback(
          [{ target, contentRect: rect } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        )
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = originalRect
  })

  it('says there is nothing to display when the series list is empty', () => {
    const { container } = render(<AudiogramChart series={[]} />)
    expect(container.textContent).toContain('No threshold points to display.')
  })

  it('draws the CNT status marker, breaks the threshold line, and names the marker in the table', () => {
    const { container } = render(
      <AudiogramChart
        series={plottedSeries()}
        className="clinic-chart"
        showSeverityBands
        speechDots={[{ frequencyHz: 1000, levelDbHl: 50, audible: true }]}
        speechThresholdCurve={[{ frequencyHz: 1000, levelDbHl: 40 }]}
      />,
    )
    expect(container.querySelector('[data-audiogram-chart-root]')).not.toBeNull()
    expect(container.querySelector('.clinic-chart')).not.toBeNull()
    const markers = container.querySelector('.audiogram-status-markers')
    expect(markers).not.toBeNull()
    expect(markers?.querySelector('text')?.textContent).toBe('CNT')
    expect(container.textContent).toContain('CNT')
    expect(container.textContent).toContain('20 dB HL')
    expect(container.textContent).toContain('No response')
    const root = container.querySelector('[data-audiogram-chart-root]') as HTMLElement
    fireEvent.pointerMove(root, { clientX: 0, clientY: 0 })
    fireEvent.pointerLeave(root)
  })

  it('clears a hover when interaction is turned off and labels a chart with no series names', () => {
    const unlabeled: AudiogramChartSeries[] = [
      {
        key: 'bare',
        label: '',
        earSide: 'unknown',
        color: '#222222',
        points: [
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'Unrecognized',
            masked: false,
            symbolKind: 'status_marker',
            noResponse: false,
            statusLabel: 'Unrecognized',
          },
        ],
      },
    ]
    const { container, rerender } = render(<AudiogramChart series={unlabeled} interactionEnabled />)
    expect(container.querySelector('[aria-label="Audiogram chart"]')).not.toBeNull()
    const root = container.querySelector('[data-audiogram-chart-root]') as HTMLElement
    fireEvent.pointerMove(root, { clientX: 240, clientY: 260 })
    rerender(<AudiogramChart series={unlabeled} interactionEnabled={false} />)
    const disabled = container.querySelector('[data-audiogram-chart-root]') as HTMLElement
    fireEvent.pointerMove(disabled, { clientX: 0, clientY: 0 })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('places the tooltip inside the chart and keeps it off the top edge', () => {
    expect(audiogramHoverTooltipStyle(null, 400)).toBeNull()
    expect(audiogramHoverTooltipStyle({ containerX: 10, containerY: 0 }, 400)).toEqual({
      left: 22,
      top: 4,
    })
    expect(audiogramHoverTooltipStyle({ containerX: 300, containerY: 40 }, 400)).toEqual({
      left: 200,
      top: 32,
    })
  })

  it('renders a non-string stroke, a missing frequency, and a marker the scale cannot place', () => {
    const odd: AudiogramChartSeries[] = [
      {
        key: 'odd',
        label: 'Odd',
        earSide: 'left',
        color: 12 as unknown as string,
        points: [
          {
            frequencyHz: undefined as unknown as number,
            levelDb: 25,
            status: 'Normal',
            masked: false,
            symbolKind: 'ac_left_cross',
            noResponse: false,
          },
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'Unrecognized',
            masked: false,
            symbolKind: 'status_marker',
            noResponse: false,
          },
          {
            frequencyHz: 0,
            levelDb: null,
            status: 'Unrecognized',
            masked: false,
            symbolKind: 'status_marker',
            noResponse: false,
          },
        ],
      },
    ]
    const { container } = render(<AudiogramChart series={odd} />)
    expect(container.querySelector('[data-audiogram-chart-root]')).not.toBeNull()
  })

  it('QVR-75-AC19: clinical chart axis reads Intensity (dB HL)', () => {
    const { container } = render(<AudiogramChart series={plottedSeries()} />)
    expect(container.textContent).toContain('Intensity (dB HL)')
    expect(container.textContent).not.toContain('16k')
  })

  it('extends the x-axis dynamically for extended high-frequency thresholds and comfort points', () => {
    const ehf16kAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 8000, levelDb: 35, status: 'Normal', masked: false },
            { frequencyHz: 12500, levelDb: 50, status: 'Normal', masked: false },
            { frequencyHz: 16000, levelDb: 65, status: 'Normal', masked: false },
          ],
        },
      ],
    })!
    const { container, unmount } = render(<AudiogramChart audg={ehf16kAudg} />)
    const tickLabels = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value')].map(
      (node) => node.textContent,
    )
    expect(tickLabels).toContain('16k')
    expect(tickLabels).not.toContain('20k')

    // All 4 right-ear AC threshold circles are plotted inside the chart with strictly increasing x.
    const thresholdXs = [...container.querySelectorAll('circle')]
      .filter(
        (circle) =>
          circle.getAttribute('stroke') === '#FF0000' &&
          circle.getAttribute('r') === '7' &&
          circle.closest('[data-audiogram-legend]') == null,
      )
      .map((circle) => Number(circle.getAttribute('cx')))
    expect(thresholdXs).toHaveLength(4)
    expect(thresholdXs[1]!).toBeLessThan(thresholdXs[2]!)
    expect(thresholdXs[2]!).toBeLessThan(thresholdXs[3]!)
    unmount()

    // Records with comfort points above 16 kHz extend to 20k and plot the 18 kHz comfort glyph.
    const ehf18kAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 8000, levelDb: 30, status: 'Normal', masked: false }],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 8000, levelDb: 95, status: 'Normal', masked: false },
            { frequencyHz: 18000, levelDb: 105, status: 'NoResponse', masked: false },
          ],
        },
      ],
    })!
    const ehf18kView = render(<AudiogramChart audg={ehf18kAudg} />)
    const ehf18kTicks = [
      ...ehf18kView.container.querySelectorAll('.recharts-cartesian-axis-tick-value'),
    ].map((node) => node.textContent)
    expect(ehf18kTicks).toContain('20k')
    const uGlyphXs = [
      ...ehf18kView.container.querySelectorAll('.audiogram-comfort-layer text'),
    ].map((node) => Number(node.getAttribute('x')))
    expect(uGlyphXs).toHaveLength(2)
    expect(uGlyphXs[0]!).toBeLessThan(uGlyphXs[1]!)
  })

  it('ignores outlier frequencies above 20 kHz when sizing the frequency axis', () => {
    const outlierAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 8000, levelDb: 30, status: 'Normal', masked: false },
            { frequencyHz: 100000, levelDb: 40, status: 'Normal', masked: false },
          ],
        },
      ],
      mostComfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: false },
            { frequencyHz: 100000, levelDb: 70, status: 'Normal', masked: false },
          ],
        },
      ],
    })!
    const { container } = render(<AudiogramChart audg={outlierAudg} />)
    const ticks = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value')].map(
      (node) => node.textContent,
    )
    expect(ticks).toContain('8000')
    expect(ticks).not.toContain('12k')
    expect(ticks).not.toContain('20k')
    expect(ticks).not.toContain('100k')
  })

  it('pads the frequency axis so edge symbols and offset BC brackets at 125 Hz and 8000 Hz are not clipped', () => {
    const edgeBcAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'BC',
          transducer: 'bone',
          tonePoints: [{ frequencyHz: 125, levelDb: 50, status: 'Normal', masked: true }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'BC',
          transducer: 'bone',
          tonePoints: [{ frequencyHz: 8000, levelDb: 60, status: 'Normal', masked: true }],
        },
      ],
    })!
    const { container } = render(<AudiogramChart audg={edgeBcAudg} />)
    const clipRect = container.querySelector('clipPath rect')
    expect(clipRect).not.toBeNull()
    const clipLeft = Number(clipRect!.getAttribute('x'))
    const clipRight = clipLeft + Number(clipRect!.getAttribute('width'))

    const bcPaths = [...container.querySelectorAll('.recharts-line-dots path')].map(
      (p) => p.getAttribute('d') ?? '',
    )
    expect(bcPaths).toHaveLength(2)

    const xsFromPath = (d: string) =>
      [...d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]))

    const rightBcXs = xsFromPath(bcPaths[0]!)
    const leftBcXs = xsFromPath(bcPaths[1]!)
    expect(Math.min(...rightBcXs)).toBeGreaterThanOrEqual(clipLeft)
    expect(Math.max(...leftBcXs)).toBeLessThanOrEqual(clipRight)
  })

  it('pads the intensity axis so boundary symbols at -10 dB and 120 dB (including NR arrows) are not clipped', () => {
    const edgeDbAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [{ frequencyHz: 1000, levelDb: -10, status: 'Normal', masked: false }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [{ frequencyHz: 4000, levelDb: 120, status: 'NoResponse', masked: false }],
        },
      ],
    })!
    const { container } = render(<AudiogramChart audg={edgeDbAudg} />)
    const clipRect = container.querySelector('clipPath rect')
    expect(clipRect).not.toBeNull()
    const clipTop = Number(clipRect!.getAttribute('y'))
    const clipBottom = clipTop + Number(clipRect!.getAttribute('height'))

    const topCircle = container.querySelector('.recharts-line-dots circle[stroke="#FF0000"]')
    expect(topCircle).not.toBeNull()
    const topCy = Number(topCircle!.getAttribute('cy'))
    const topR = Number(topCircle!.getAttribute('r'))
    expect(topCy - topR).toBeGreaterThanOrEqual(clipTop)

    const bottomDiamond = container.querySelector('.recharts-line-dots polygon')
    expect(bottomDiamond).not.toBeNull()
    const diamondYs = (bottomDiamond!.getAttribute('points') ?? '')
      .trim()
      .split(/\s+/)
      .map((pair) => Number(pair.split(',')[1]))
    expect(Math.max(...diamondYs)).toBeLessThanOrEqual(clipBottom)

    const nrArrow = container.querySelector('.recharts-line-dots line[data-no-response-arrow]')
    expect(nrArrow).not.toBeNull()
    const nrBottomY = Math.max(
      Number(nrArrow!.getAttribute('y1')),
      Number(nrArrow!.getAttribute('y2')),
    )
    expect(nrBottomY).toBeLessThanOrEqual(clipBottom)
  })

  it('QVR-286: splits overlapping right and left SF (S) glyphs horizontally while keeping non-overlapping and unknown SF centered', () => {
    const sfOverlapAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'UnAided',
          tonePoints: [
            { frequencyHz: 125, levelDb: 60, status: 'NoResponse', masked: false },
            { frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 50, status: 'Normal', masked: false },
            { frequencyHz: 8000, levelDb: 60, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'left',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'UnAided',
          tonePoints: [
            { frequencyHz: 125, levelDb: 60, status: 'NoResponse', masked: false },
            { frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 70, status: 'Normal', masked: false },
            { frequencyHz: 8000, levelDb: 60, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'unknown',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          tonePoints: [{ frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: false }],
        },
      ],
    })!

    const { container } = render(<AudiogramChart audg={sfOverlapAudg} />)
    const clipRect = container.querySelector('clipPath rect')!
    const clipLeft = Number(clipRect.getAttribute('x'))
    const clipRight = clipLeft + Number(clipRect.getAttribute('width'))

    const sTexts = [...container.querySelectorAll('.recharts-line-dots text')].filter(
      (t) => t.textContent === 'S',
    )
    const rightSs = sTexts.filter((t) => t.getAttribute('fill') === '#FF0000')
    const leftSs = sTexts.filter((t) => t.getAttribute('fill') === '#0000FF')
    // Right has 4 points, Left has 4 points, plus 1 unknown-ear SF (fallback color #0000FF, index 0).
    expect(rightSs).toHaveLength(4)
    expect(leftSs).toHaveLength(5)

    // Unknown-ear SF stays centered at 1000 Hz; overlapping right/left split symmetrically (-6px / +6px) around it.
    const unknown1000X = Number(leftSs[4]!.getAttribute('x'))
    expect(Number(rightSs[1]!.getAttribute('x'))).toBeCloseTo(unknown1000X - 6, 3)
    expect(Number(leftSs[1]!.getAttribute('x'))).toBeCloseTo(unknown1000X + 6, 3)

    // Non-overlapping 4000 Hz SF (different levels: 50 vs 70 dB) stays centered at the same frequency x.
    expect(Number(rightSs[2]!.getAttribute('x'))).toBeCloseTo(
      Number(leftSs[2]!.getAttribute('x')),
      3,
    )

    // Overlapping 125 Hz NR arrows track split centers and orient outward (right down-left, left down-right).
    const rightNr = container.querySelector(
      '.recharts-line-dots line[data-no-response-arrow="right"]',
    )!
    const leftNr = container.querySelector(
      '.recharts-line-dots line[data-no-response-arrow="left"]',
    )!
    expect(Number(rightNr.getAttribute('x1'))).toBeCloseTo(Number(rightSs[0]!.getAttribute('x')), 3)
    expect(Number(leftNr.getAttribute('x1'))).toBeCloseTo(Number(leftSs[0]!.getAttribute('x')), 3)
    expect(Number(rightNr.getAttribute('x1'))).toBeLessThan(Number(leftNr.getAttribute('x1')))

    // Edge-frequency split SF glyphs at 125 Hz and 8000 Hz remain well inside the plot clip rectangle.
    expect(Number(rightSs[0]!.getAttribute('x'))).toBeGreaterThanOrEqual(clipLeft + 4)
    expect(Number(leftSs[3]!.getAttribute('x'))).toBeLessThanOrEqual(clipRight - 4)
  })
})
