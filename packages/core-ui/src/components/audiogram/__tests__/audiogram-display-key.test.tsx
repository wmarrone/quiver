import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseAudgData } from '../audg-data.js'
import { AudiogramChart } from '../audiogram-chart.js'
import { AudiogramDisplayLegend } from '../audiogram-display-legend.js'
import {
  ALL_ON_AUDIOGRAM_DISPLAY_KEY,
  AUDIOGRAM_DISPLAY_KEY_IDS,
  type AudiogramDisplayKey,
  type AudiogramDisplayPresence,
} from '../audiogram-display-key.js'

const LEGEND_LABELS = [
  'AC thresholds',
  'BC thresholds',
  'Sound field',
  'Binaural',
  'Masking',
  'No response',
  'Status markers',
  'Tone UCL',
  'Tone MCL',
  'SRT',
  'Speech discrimination',
  'Speech MCL',
  'Speech UCL',
  'Weber',
] as const

const TONE_UCL_OFF: AudiogramDisplayKey = {
  acThresholds: true,
  bcThresholds: true,
  soundField: true,
  binaural: true,
  masking: true,
  noResponse: true,
  statusMarkers: true,
  toneUcl: false,
  toneMcl: true,
  srt: true,
  speechDiscrimination: true,
  speechMcl: true,
  speechUcl: true,
  weber: true,
}

function tone(
  frequencyHz: number,
  levelDb: number | string,
  status: string,
  extra: Record<string, unknown> = {},
) {
  return { frequencyHz, levelDb, status, masked: false, ...extra }
}

const FULL_AUDG = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      conditions: { StimulusSignalOutput: 'VendorFreeTextLegend' },
      tonePoints: [
        tone(500, 21, 'Normal'),
        tone(1000, 26, 'NoResponse'),
        tone(2000, 91, 'CouldNotTest'),
        tone(3000, 91, 'DidNotTest'),
        tone(4000, 91, 'NotMeasurable'),
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'BC',
      tonePoints: [tone(1000, 22, 'Normal', { masked: true, maskingLevelDb: 50 })],
    },
    {
      earSide: 'left',
      stimulusOutput: 'SF',
      tonePoints: [tone(2000, 23, 'Normal')],
    },
    {
      earSide: 'binaural',
      stimulusOutput: 'AC',
      tonePoints: [tone(500, 24, 'Normal')],
    },
  ],
  mostComfortableLevel: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      tonePoints: [tone(500, 40, 'Normal'), tone(1000, 55, 'Normal'), tone(0, 10, 'Normal')],
    },
    {
      earSide: 'binaural',
      stimulusOutput: 'AC',
      tonePoints: [tone(2000, 45, 'Normal')],
    },
  ],
  uncomfortableLevel: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      tonePoints: [tone(500, 80, 'Normal'), tone(1000, 90, 'Normal')],
    },
  ],
  speechReception: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      points: [{ stimulusLevelDb: 40, status: 'Normal' }],
    },
    {
      earSide: 'left',
      stimulusOutput: 'SF',
      points: [{ stimulusLevelDb: 33 }],
    },
    {
      earSide: 'unknown',
      points: [{ stimulusLevelDb: 31 }],
    },
  ],
  speechDiscrimination: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      points: [{ stimulusLevelDb: 55, scorePercent: 80, status: 'Normal' }],
    },
  ],
  speechMostComfortableLevel: [
    { earSide: 'left', stimulusOutput: 'AC', points: [{ stimulusLevelDb: 43 }] },
  ],
  speechUncomfortableLevel: [
    { earSide: 'left', stimulusOutput: 'AC', points: [{ stimulusLevelDb: 44 }] },
  ],
  weber: {
    earSide: 'binaural',
    points: [
      { frequencyHz: 1000, lateralization: 'left' },
      { frequencyHz: 2000, lateralization: 'midline' },
      { frequencyHz: 4000, lateralization: 'unknown' },
    ],
  },
  additionalMasking: [{ frequencyHz: 750, maskingLevelDb: 35 }],
}

function installChartDom() {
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
  if (typeof globalThis.PointerEvent === 'undefined') {
    globalThis.PointerEvent = class PointerEvent extends MouseEvent {} as typeof PointerEvent
  }
  HTMLElement.prototype.getBoundingClientRect = () => rect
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
}

/** Stroked threshold circles on the plot. The legend's sample symbols are not data points. */
function strokedCircles(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('circle')].filter(
    (circle) =>
      circle.getAttribute('stroke') !== 'none' &&
      circle.getAttribute('r') === '5' &&
      circle.closest('[data-audiogram-legend]') == null,
  )
}

describe('audiogram display key', () => {
  const originalRect = HTMLElement.prototype.getBoundingClientRect

  beforeEach(() => {
    installChartDom()
  })

  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = originalRect
  })

  it('QVR-68-AC1: comfort glyphs and speech table list the measures', () => {
    const audg = parseAudgData(FULL_AUDG)
    const { container } = render(<AudiogramChart audg={audg} />)
    const marks = [...container.querySelectorAll('text')]
    const mcl = marks.find(
      (node) => node.textContent === 'M' && node.getAttribute('fill') === '#0000FF',
    )
    const ucl = marks.find(
      (node) => node.textContent === 'U' && node.getAttribute('fill') === '#FF0000',
    )
    const binaural = marks.find(
      (node) => node.textContent === 'M' && node.getAttribute('fill') === '#333333',
    )
    expect(mcl).toBeTruthy()
    expect(ucl).toBeTruthy()
    expect(binaural).toBeTruthy()
    expect(
      container.querySelector('[data-comfort-glyph="M"]')?.getAttribute('stroke-dasharray'),
    ).toBe('4 3')
    expect(
      container.querySelector('[data-comfort-glyph="U"]')?.getAttribute('stroke-dasharray'),
    ).toBe('4 3')
    const table = screen.getByRole('table', { name: 'Speech results' })
    expect(table.textContent).toContain('40')
    expect(table.textContent).toContain('80')
    expect(table.textContent).toContain('Left')
    expect(table.textContent).toContain('SF')
    expect(table.textContent).toContain('1000 Left')
    expect(table.textContent).toContain('Midline')
    expect(table.textContent).toContain('750 35')
    expect(table.textContent).not.toContain('VendorFreeTextLegend')
  })

  it('QVR-68-AC2: legend lists only the fourteen present entries', () => {
    const { unmount } = render(<AudiogramChart audg={parseAudgData(FULL_AUDG)} />)
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      ...LEGEND_LABELS,
    ])
    expect(screen.queryByRole('button', { name: 'VendorFreeTextLegend' })).toBeNull()
    unmount()

    render(
      <AudiogramChart
        audg={parseAudgData({
          noahStandardVersion: '500',
          ears: [
            {
              earSide: 'left',
              stimulusOutput: 'AC',
              tonePoints: [tone(1000, 20, 'Normal')],
            },
          ],
        })}
      />,
    )
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'AC thresholds',
    ])
    expect(screen.queryByRole('button', { name: 'Tone MCL' })).toBeNull()
  })

  it('QVR-68-AC5: turning one entry off hides that measure', () => {
    const audg = parseAudgData(FULL_AUDG)
    const before = JSON.stringify(audg)
    const { container } = render(<AudiogramChart audg={audg} />)
    const hide = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name }))
    }

    hide('AC thresholds')
    expect(container.textContent).not.toContain('21 dB HL')
    hide('BC thresholds')
    expect(container.textContent).not.toContain('22 dB HL')
    hide('Sound field')
    expect(container.textContent).not.toContain('23 dB HL')
    hide('Binaural')
    expect(container.textContent).not.toContain('24 dB HL')
    hide('Masking')
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).not.toContain(
      '750 35',
    )
    hide('No response')
    expect(container.textContent).not.toContain('26 dB HL')
    hide('Status markers')
    expect(screen.queryByText('CNT')).toBeNull()
    expect(screen.queryByText('DNT')).toBeNull()
    expect(screen.queryByText('NM')).toBeNull()
    hide('Tone UCL')
    expect(container.querySelector('[data-comfort-glyph="U"]')).toBeNull()
    hide('Tone MCL')
    expect(container.querySelector('[data-comfort-glyph="M"]')).toBeNull()
    hide('SRT')
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).not.toContain('33')
    hide('Speech discrimination')
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).not.toContain('80')
    hide('Speech MCL')
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).not.toContain('43')
    hide('Speech UCL')
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).not.toContain('44')
    hide('Weber')
    expect(screen.queryByRole('table', { name: 'Speech results' })).toBeNull()
    expect(container.textContent).not.toContain('1000 Left')
    expect(JSON.stringify(audg)).toBe(before)
    expect(screen.getByRole('button', { name: 'Tone MCL' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
  })

  it('QVR-68-AC10: hidden status and no-response points are not thresholds', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            tone(1000, 30, 'Normal'),
            tone(2000, 50, 'NoResponse'),
            tone(4000, 91, 'CouldNotTest'),
          ],
        },
      ],
    })
    const { container } = render(<AudiogramChart audg={audg} />)
    const listed = () => container.querySelector('table')?.textContent ?? ''
    expect(container.querySelector('.audiogram-status-markers')?.textContent).toContain('CNT')
    expect(listed()).toContain('4000')
    expect(listed()).toContain('30')
    expect(listed()).toContain('50')

    fireEvent.click(screen.getByRole('button', { name: 'Status markers' }))
    expect(container.querySelector('.audiogram-status-markers')?.textContent ?? '').not.toContain(
      'CNT',
    )
    expect(listed()).not.toContain('4000')
    expect(listed()).not.toContain('CNT')
    expect(listed()).toContain('30')
    expect(listed()).toContain('50')
    // The 30 dB and 50 dB (no response) points stay drawn; the could-not-test point never is.
    expect(strokedCircles(container)).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'No response' }))
    expect(strokedCircles(container)).toHaveLength(1)
    expect(listed()).not.toContain('50')
    expect(listed()).toContain('30')
    expect(container.textContent).not.toContain('50 dB HL')
  })

  it('QVR-68-AC11: legend names are the fourteen literals', () => {
    render(<AudiogramChart audg={parseAudgData(FULL_AUDG)} />)
    for (const label of LEGEND_LABELS) {
      expect(screen.getByRole('button', { name: label }).textContent).toBe(label)
    }
    expect(screen.queryByRole('button', { name: 'VendorFreeTextLegend' })).toBeNull()
  })

  it('QVR-67-AC6: out-of-range and non-HL comfort levels are kept and not plotted', () => {
    const payload = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [tone(1000, 20, 'Normal')],
        },
      ],
      mostComfortableLevel: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [tone(500, 40, 'Normal'), tone(1000, 'nope', 'Normal')],
        },
      ],
      uncomfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            tone(500, 500, 'Normal', { levelUnit: 'hl' }),
            tone(1000, 90, 'Normal', { levelUnit: 'spl' }),
          ],
        },
      ],
      speechUncomfortableLevel: [
        { earSide: 'left', points: [{ stimulusLevelDb: 500, status: 'Loud' }] },
      ],
    }
    const audg = parseAudgData(payload)
    expect(audg?.uncomfortableLevel?.[0]?.tonePoints[0]?.levelDb).toBe(500)
    expect(audg?.uncomfortableLevel?.[0]?.tonePoints[1]?.levelUnit).toBe('spl')
    expect(audg?.mostComfortableLevel?.[0]?.tonePoints.map((point) => point.levelDb)).toEqual([40])
    const { container } = render(<AudiogramChart audg={audg} />)
    expect(container.querySelector('[data-comfort-glyph="M"]')).not.toBeNull()
    expect(
      container.querySelector('text')?.textContent === 'U' ||
        container.querySelector('[data-comfort-glyph="U"]'),
    ).toBeFalsy()
    expect([...container.querySelectorAll('text')].some((node) => node.textContent === 'U')).toBe(
      false,
    )
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).toContain('—')
    expect(screen.getByRole('table', { name: 'Speech results' }).textContent).toContain('Loud')
  })

  it('renders no legend buttons when every entry is absent', () => {
    const present = Object.fromEntries(
      AUDIOGRAM_DISPLAY_KEY_IDS.map((id) => [id, false]),
    ) as AudiogramDisplayPresence
    render(
      <AudiogramDisplayLegend
        present={present}
        displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY}
        onToggle={() => undefined}
      />,
    )
    expect(screen.queryByRole('group', { name: 'Audiogram display' })).toBeNull()
  })

  it('draws a preset that starts tone UCL off', () => {
    const { container } = render(
      <AudiogramChart audg={parseAudgData(FULL_AUDG)} displayKeyPreset={TONE_UCL_OFF} />,
    )
    expect(container.querySelector('[data-comfort-glyph="U"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Tone UCL' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
  })
})
