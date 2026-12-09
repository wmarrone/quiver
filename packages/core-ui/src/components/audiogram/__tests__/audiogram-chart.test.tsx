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
          circle.closest('[data-audiogram-legend], [data-audiogram-key-panel]') == null,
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

    const nrArrow = container.querySelector(
      '.audiogram-no-response-arrows line[data-no-response-arrow]',
    )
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
      '.audiogram-no-response-arrows line[data-no-response-arrow="right"]',
    )!
    const leftNr = container.querySelector(
      '.audiogram-no-response-arrows line[data-no-response-arrow="left"]',
    )!
    expect(Number(rightNr.getAttribute('x1'))).toBeCloseTo(Number(rightSs[0]!.getAttribute('x')), 3)
    expect(Number(leftNr.getAttribute('x1'))).toBeCloseTo(Number(leftSs[0]!.getAttribute('x')), 3)
    expect(Number(rightNr.getAttribute('x1'))).toBeLessThan(Number(leftNr.getAttribute('x1')))

    // Edge-frequency split SF glyphs at 125 Hz and 8000 Hz remain well inside the plot clip rectangle.
    expect(Number(rightSs[0]!.getAttribute('x'))).toBeGreaterThanOrEqual(clipLeft + 4)
    expect(Number(leftSs[3]!.getAttribute('x'))).toBeLessThanOrEqual(clipRight - 4)
  })

  it('breaks threshold lines at NoResponse points, dashes overlapping L/R lines, and splits overlapping AC symbols', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 20, status: 'Normal', masked: true },
            { frequencyHz: 3000, levelDb: 90, status: 'NoResponse', masked: true },
          ],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 20, status: 'Normal', masked: true },
            { frequencyHz: 3000, levelDb: 90, status: 'NoResponse', masked: true },
          ],
        },
      ],
    })!

    const { container } = render(<AudiogramChart audg={audg} />)
    const linesLayer = container.querySelector('.audiogram-threshold-lines')!
    const allSegments = [...linesLayer.querySelectorAll('line[data-threshold-segment]')]
    // Each ear connects 500->1000 and 1000->2000 (2 segments each), and stops before 3000 Hz NR.
    expect(allSegments).toHaveLength(4)
    const dashedLeft = allSegments.filter(
      (line) => line.getAttribute('data-overlap-dashed') === 'true',
    )
    expect(dashedLeft).toHaveLength(2)
    expect(dashedLeft[0]?.getAttribute('stroke-dasharray')).toBe('5 5')

    // Threshold lines render ABOVE gridlines (.recharts-reference-line) so horizontal gridlines never wash them out.
    const gridLine = container.querySelector('.recharts-reference-line')!
    expect(
      Boolean(gridLine.compareDocumentPosition(linesLayer) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)

    // Overlapping Right O and Left X at 500 Hz split horizontally (-9px / +9px -> uniform 2px inner clearance).
    const rightCircles = [...container.querySelectorAll('.recharts-line-dots circle')].filter(
      (c) => c.getAttribute('stroke') === '#FF0000' && c.getAttribute('r') === '7',
    )
    const leftCrosses = [...container.querySelectorAll('.recharts-line-dots g[stroke="#0000FF"]')]
    expect(rightCircles).toHaveLength(2)
    expect(leftCrosses).toHaveLength(2)
    const rightX500 = Number(rightCircles[0]!.getAttribute('cx'))
    const leftX500Line = leftCrosses[0]!.querySelector('line')!
    const leftCenter500 =
      (Number(leftX500Line.getAttribute('x1')) + Number(leftX500Line.getAttribute('x2'))) / 2
    expect(leftCenter500 - rightX500).toBeCloseTo(18, 3)

    // Both NR arrowheads render in the top overlay layer above all dot symbols.
    const nrLayer = container.querySelector('.audiogram-no-response-arrows')!
    expect(nrLayer.querySelectorAll('path[data-no-response-tip]')).toHaveLength(2)
    const dotGroups = [...container.querySelectorAll('.recharts-line-dots')]
    const lastDots = dotGroups.at(-1)!
    expect(
      Boolean(lastDots.compareDocumentPosition(nrLayer) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
  })

  it('paints dashed overlapping Left segments on top of solid Right segments even when Left precedes Right in XML order', () => {
    const leftFirstAudg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            { frequencyHz: 500, levelDb: 10, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 10, status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            { frequencyHz: 500, levelDb: 10, status: 'Normal', masked: false },
            { frequencyHz: 1000, levelDb: 10, status: 'Normal', masked: false },
          ],
        },
      ],
    })!

    const { container } = render(<AudiogramChart audg={leftFirstAudg} />)
    const lines = [
      ...container.querySelectorAll('.audiogram-threshold-lines line[data-threshold-segment]'),
    ]
    expect(lines).toHaveLength(2)
    // Solid right segment renders first; dashed left segment renders second (on top).
    expect(lines[0]?.getAttribute('data-overlap-dashed')).toBeNull()
    expect(lines[0]?.getAttribute('stroke')).toBe('#FF0000')
    expect(lines[1]?.getAttribute('data-overlap-dashed')).toBe('true')
    expect(lines[1]?.getAttribute('stroke')).toBe('#0000FF')
  })

  it('places multi-ear status markers below 120 dB with explicit curve attribution so they never collide with 110 dB curves', () => {
    const noah4Like = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 10, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 10, status: 'NotMeasurable', masked: true },
            { frequencyHz: 8000, levelDb: 10, status: 'NotMeasurable', masked: false },
          ],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 10, status: 'Normal', masked: false },
            { frequencyHz: 4000, levelDb: 10, status: 'NotMeasurable', masked: true },
            { frequencyHz: 8000, levelDb: 10, status: 'NotMeasurable', masked: false },
          ],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'Aided1',
          tonePoints: [
            { frequencyHz: 4000, levelDb: 110, status: 'Normal', masked: false },
            { frequencyHz: 8000, levelDb: 110, status: 'NoResponse', masked: false },
          ],
        },
      ],
    })!

    const { container } = render(<AudiogramChart audg={noah4Like} />)
    const aidedATexts = [...container.querySelectorAll('.recharts-line-dots text')].filter(
      (t) => t.textContent === 'A',
    )
    expect(aidedATexts).toHaveLength(2)
    const binaural110Y = Number(aidedATexts[0]!.getAttribute('y'))

    const statusTexts = [...container.querySelectorAll('.audiogram-status-markers text')]
    // Right (red) and Left (blue) NM both render at 4000 Hz and 8000 Hz on separate vertical rows below 110 dB.
    expect(statusTexts).toHaveLength(4)
    const redNms = statusTexts.filter((t) => t.getAttribute('fill') === '#FF0000')
    const blueNms = statusTexts.filter((t) => t.getAttribute('fill') === '#0000FF')
    expect(redNms).toHaveLength(2)
    expect(blueNms).toHaveLength(2)
    expect(Number(redNms[0]!.getAttribute('y'))).toBeGreaterThan(binaural110Y + 16)
    expect(Number(blueNms[0]!.getAttribute('y'))).toBeGreaterThan(
      Number(redNms[0]!.getAttribute('y')),
    )

    const summary = container.querySelector('[data-audiogram-status-summary]')
    expect(summary?.textContent).toContain('4000 Hz:')
    expect(summary?.textContent).toContain('Right AC (NM)')
    expect(summary?.textContent).toContain('Left AC (NM)')
    expect(summary?.textContent).toContain('8000 Hz:')
  })

  it('plots Format 502 primary and additional masked points together, renders additional status markers, and shows the compact tone masking table', () => {
    const format502 = parseAudgData({
      noahStandardVersion: '502',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          tonePoints: [
            {
              frequencyHz: 500,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: { levelDb: 30, maskingLevelDb: 40, status: 'Normal' },
            },
            {
              frequencyHz: 1000,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: {
                levelDb: 30,
                maskingLevelDb: 40,
                status: 'AlwaysResponse',
              },
            },
            {
              frequencyHz: 1500,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: { maskingLevelDb: 40, status: 'NotMeasurable' },
            },
            {
              frequencyHz: 2000,
              levelDb: 10,
              status: 'Normal',
              masked: false,
              additionalMaskingPoint: { levelDb: 30, maskingLevelDb: 40, status: 'NoResponse' },
            },
          ],
        },
      ],
    })!

    const { container } = render(<AudiogramChart audg={format502} />)
    // Primary unmasked circles (4) and additional masked triangles (3: 500, 1000, 2000) both render.
    const rightCircles = [...container.querySelectorAll('.recharts-line-dots circle')].filter(
      (c) => c.getAttribute('stroke') === '#FF0000' && c.getAttribute('r') === '7',
    )
    const rightTriangles = container.querySelectorAll('.recharts-line-dots polygon')
    expect(rightCircles).toHaveLength(4)
    expect(rightTriangles).toHaveLength(3)

    // Additional masked connecting line renders dashed (3 3) between 500 and 1000 Hz, breaking before 1500 NM.
    const additionalLines = container.querySelectorAll(
      '.audiogram-threshold-lines line[data-additional-masked="true"]',
    )
    expect(additionalLines).toHaveLength(1)
    expect(additionalLines[0]?.getAttribute('stroke-dasharray')).toBe('3 3')

    // Additional masked NM at 1500 Hz renders in the status strip + summary with (masked) curve attribution.
    const summary = container.querySelector('[data-audiogram-status-summary]')
    expect(summary?.textContent).toContain('1500 Hz:')
    expect(summary?.textContent).toContain('Right AC (masked) (NM)')

    // Additional masked NR arrow at 2000 Hz renders in the top overlay layer.
    expect(
      container.querySelectorAll(
        '.audiogram-no-response-arrows line[data-no-response-arrow="right"]',
      ),
    ).toHaveLength(1)

    // Legend shows both primary and Format 502 additional masked series (with dashed swatch).
    const legend = container.querySelector('[data-audiogram-legend]')!
    expect(legend.textContent).toContain('Right AC, headphone')
    expect(legend.textContent).toContain('Right AC, headphone (additional masked)')
    expect(legend.querySelector('line[stroke-dasharray="3 3"]')).not.toBeNull()

    // Compact tone masking table renders below the chart with 40 dB at 500, 1k, 1.5k, 2k.
    const maskingTable = container.querySelector('[data-audiogram-masking-table]')
    expect(maskingTable?.textContent).toContain('Right AC, headphone')
    expect(maskingTable?.textContent).toContain('40')

    // Toggling Masking off hides both the additional masked series and the tone masking table.
    const maskingButton = [...container.querySelectorAll('button')].find(
      (btn) => btn.textContent === 'Masking',
    )!
    fireEvent.click(maskingButton)
    expect(container.querySelectorAll('.recharts-line-dots polygon')).toHaveLength(0)
    expect(container.querySelector('[data-audiogram-masking-table]')).toBeNull()
  })
})
