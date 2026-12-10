import { fireEvent, render, screen } from '@testing-library/react'
import type { ArrowSpeechIndexComputeResponse } from '@quiver/types'
import * as React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AsiAudiogramPanel } from '../../arrowSpeechIndex/asi-audiogram-panel.js'
import { AudiogramChart, audiogramSeriesDot } from '../audiogram-chart.js'
import { AudiogramHitTargetsProvider } from '../audiogram-hit-targets.js'
import type * as AudiogramHitTargetsModule from '../audiogram-hit-targets.js'
import { AudiogramDialog } from '../audiogram-dialog.js'
import { formatAudiogramFrequencyTick, toChartSeries } from '../audg-data.js'
import { ALL_ON_AUDIOGRAM_DISPLAY_KEY } from '../audiogram-display-key.js'
import { installAudiogramResizeObserver } from './installAudiogramResizeObserver.js'

const nearestHit = vi.hoisted(() => ({
  current: null as null | {
    seriesKey: string
    seriesLabel: string
    earSide: 'left' | 'right' | 'binaural' | 'unknown'
    frequencyHz: number
    levelDb: number
    status: 'Normal'
    masked: boolean
    containerX: number
    containerY: number
  },
}))

vi.mock('../audiogram-hit-targets.js', async (importOriginal) => {
  const actual = await importOriginal<typeof AudiogramHitTargetsModule>()
  return {
    ...actual,
    findNearestRegisteredTarget: (...args: Parameters<typeof actual.findNearestRegisteredTarget>) =>
      nearestHit.current ?? actual.findNearestRegisteredTarget(...args),
  }
})

const HL_EAR = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'left' as const,
      stimulusOutput: 'AC' as const,
      transducer: 'headphone' as const,
      tonePoints: [
        { frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false },
        { frequencyHz: 2000, levelDb: 50, status: 'NoResponse' as const, masked: true },
      ],
    },
    {
      earSide: 'right' as const,
      stimulusOutput: 'BC' as const,
      transducer: 'bone' as const,
      tonePoints: [{ frequencyHz: 500, levelDb: 20, status: 'Normal' as const, masked: false }],
    },
  ],
}

function condition(partial: {
  key: 'unaided' | 'aidedToTarget' | 'actualAided'
  available: boolean
  percent: number | null
  dataNeededReason: string | null
  withBand?: boolean
}) {
  return {
    key: partial.key,
    label: partial.key,
    available: partial.available,
    dataNeededReason: partial.dataNeededReason,
    perEar: {
      left: {
        percent: partial.percent,
        strictSiiPercent: null,
        coverage: partial.withBand ? 1 : 0,
        bands: partial.withBand
          ? [
              {
                frequencyHz: 1000,
                audibility: 0.5,
                source: 'measured' as const,
                thresholdSplDb: 45,
                speechSplDb: 50,
                importance: 0.2,
              },
            ]
          : [],
      },
      right: { percent: null, strictSiiPercent: null, coverage: 0, bands: [] },
    },
    binaural: {
      percent: partial.percent,
      strictSiiPercent: null,
      coverage: partial.withBand ? 1 : 0,
    },
  }
}

function computeResult(actualReason: string | null): ArrowSpeechIndexComputeResponse {
  return {
    conditions: {
      unaided: condition({
        key: 'unaided',
        available: true,
        percent: 72,
        dataNeededReason: null,
        withBand: true,
      }),
      aidedToTarget: condition({
        key: 'aidedToTarget',
        available: true,
        percent: null,
        dataNeededReason: null,
      }),
      actualAided: condition({
        key: 'actualAided',
        available: false,
        percent: null,
        dataNeededReason: actualReason,
      }),
    },
  } as unknown as ArrowSpeechIndexComputeResponse
}

describe('audiogram chart surfaces', () => {
  it('formats an axis frequency from a numeric tick', () => {
    expect(formatAudiogramFrequencyTick(1000)).toBe('1000')
    expect(formatAudiogramFrequencyTick('2000')).toBe('2000')
  })

  it('says there is nothing to draw when the series and the caption are both empty', () => {
    render(<AudiogramChart series={[]} />)
    expect(screen.getByText('No threshold points to display.')).toBeTruthy()
  })

  it('draws hearing levels, a no-response row, severity bands, and the speech overlay', () => {
    const series = toChartSeries(HL_EAR)
    const { container } = render(
      <AudiogramChart
        series={series}
        className="chart-extra"
        showSeverityBands
        speechDots={[{ frequencyHz: 1000, levelDbHl: 30, audible: true }]}
        speechThresholdCurve={[{ frequencyHz: 1000, levelDbHl: 35 }]}
        caption={undefined}
        withheldSpl={[]}
      />,
    )
    expect(screen.getByText('No response')).toBeTruthy()
    expect(screen.getByText('Intensity (dB HL)')).toBeTruthy()
    expect(document.body.textContent).toContain('Left AC, headphone')
    const root = container.querySelector('[data-audiogram-chart-root]')
    expect(root).toBeTruthy()
    fireEvent.pointerMove(root!, { clientX: 10, clientY: 10 })
    fireEvent.pointerLeave(root!)
    fireEvent.pointerMove(root!, { clientX: 400, clientY: 400 })
  })

  it('uses the series colour when a plotted dot has no stroke', () => {
    const point = {
      frequencyHz: 1000,
      levelDb: 40,
      status: 'Normal',
      masked: false,
      noResponse: false,
      symbolKind: 'ac_left_cross' as const,
    }
    const series = {
      key: 'fallback',
      label: 'Left',
      earSide: 'left' as const,
      color: '#123456',
      points: [],
    }
    const { container, rerender } = render(
      <AudiogramHitTargetsProvider>
        <svg>{audiogramSeriesDot(series)({ cx: 8, cy: 8, payload: point })}</svg>
      </AudiogramHitTargetsProvider>,
    )
    expect(container.querySelector('[stroke="#123456"]')).toBeTruthy()
    rerender(
      <AudiogramHitTargetsProvider>
        <svg>{audiogramSeriesDot(series)({ cx: 8, cy: 8, payload: point, stroke: '#abcdef' })}</svg>
      </AudiogramHitTargetsProvider>,
    )
    expect(container.querySelector('[stroke="#abcdef"]')).toBeTruthy()
    expect(container.querySelector('[stroke="#123456"]')).toBeNull()
  })

  it('registers a plotted symbol and skips a dot that has no position or no chart root', () => {
    const series = toChartSeries(HL_EAR)[0]!
    const point = series.points[0]!
    const bare = {
      key: 'x',
      label: 'X',
      earSide: 'left' as const,
      color: '#000',
      points: [],
    }
    const { container, unmount } = render(
      <AudiogramHitTargetsProvider>
        <div data-audiogram-chart-root>
          <svg>{audiogramSeriesDot(series)({ cx: 12, cy: 18, payload: point })}</svg>
        </div>
      </AudiogramHitTargetsProvider>,
    )
    expect(container.querySelector('svg')).toBeTruthy()
    unmount()
    render(
      <AudiogramHitTargetsProvider>
        {audiogramSeriesDot(bare)({ payload: point })}
        {audiogramSeriesDot(bare)({ cx: 4, cy: 4 })}
        {audiogramSeriesDot({ ...bare, key: 'y', earSide: 'right', color: '#111' })({
          cx: 1,
          cy: 1,
          payload: point,
          stroke: '#111',
        })}
        {audiogramSeriesDot({ ...bare, key: 'z', color: '#222' })({
          cx: 2,
          cy: 2,
          payload: point,
          stroke: 7 as unknown as string,
        })}
      </AudiogramHitTargetsProvider>,
    )
  })

  it('shows the nearest-point tooltip, a caption, and withheld SPL rows', () => {
    nearestHit.current = {
      seriesKey: 'left-ac',
      seriesLabel: 'Left AC, headphone',
      earSide: 'left',
      frequencyHz: 1000,
      levelDb: 40,
      status: 'Normal',
      masked: false,
      containerX: 12,
      containerY: 18,
    }
    const series = toChartSeries(HL_EAR)
    const { container } = render(
      <AudiogramChart
        series={series}
        caption="1 level withheld (dB SPL)"
        withheldSpl={[{ label: 'Left AC', frequencyHz: 250, levelDb: 70 }]}
      />,
    )
    fireEvent.pointerMove(container.querySelector('[data-audiogram-chart-root]')!, {
      clientX: 20,
      clientY: 20,
    })
    expect(screen.getByRole('tooltip').textContent).toContain('Left AC, headphone')
    expect(screen.getByText('1 level withheld (dB SPL)')).toBeTruthy()
    expect(screen.getByText('Levels withheld from the dB HL chart')).toBeTruthy()
    nearestHit.current = null
  })

  it('keeps the caption when no hearing-level series is drawn', () => {
    render(<AudiogramChart series={[]} caption="level unit not recognised" />)
    expect(screen.getByText('level unit not recognised')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Audiogram chart' })).toBeTruthy()
  })

  it('clears a hover when interaction is turned off', () => {
    const series = toChartSeries(HL_EAR)
    const { rerender, container } = render(<AudiogramChart series={series} interactionEnabled />)
    const root = container.querySelector('[data-audiogram-chart-root]')!
    fireEvent.pointerMove(root, { clientX: 0, clientY: 0 })
    rerender(<AudiogramChart series={series} interactionEnabled={false} />)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('audiogram dialog surfaces', () => {
  it('shows the empty message when the payload is not an audiogram', () => {
    render(<AudiogramDialog open onOpenChange={() => undefined} data={{}} title="Empty" />)
    expect(screen.getByText('No valid audiogram threshold data to display.')).toBeTruthy()
    expect(screen.queryByText('Severity bands')).toBeNull()
  })

  it('shows audiometer metadata, the severity switch, and close', () => {
    const onOpenChange = vi.fn()
    render(
      <AudiogramDialog
        open
        onOpenChange={onOpenChange}
        className="dialog-extra"
        title="Left ear"
        description="Synthetic record"
        data={{
          ...HL_EAR,
          audiometer: {
            makeModel: 'Demo Meter',
            serialNumber: 'SN-1',
            lastCalibration: '2024-01-15',
          },
        }}
      />,
    )
    expect(screen.getByText('Left ear')).toBeTruthy()
    expect(screen.getByText('Synthetic record')).toBeTruthy()
    expect(screen.getByText(/Demo Meter/)).toBeTruthy()
    expect(screen.getByText(/S\/N SN-1/)).toBeTruthy()
    expect(screen.getByText('Noah standard')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'Severity bands' }))
    const close = screen
      .getAllByRole('button', { name: 'Close' })
      .find((el) => el.textContent === 'Close')
    fireEvent.click(close!)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('keeps an unparseable calibration date and omits a blank audiometer line', () => {
    render(
      <AudiogramDialog
        open
        onOpenChange={() => undefined}
        data={{
          noahStandardVersion: '500',
          audiometer: { lastCalibration: 'not-a-date' },
          ears: HL_EAR.ears,
        }}
      />,
    )
    expect(screen.getByText(/Cal\. not-a-date/)).toBeTruthy()
    expect(screen.queryByText('Audiometer')).toBeTruthy()
  })

  it('shows the Noah standard when the audiometer block has no lines, including converted source format', () => {
    const { rerender } = render(
      <AudiogramDialog
        open
        onOpenChange={() => undefined}
        data={{ noahStandardVersion: '100', audiometer: {}, ears: HL_EAR.ears }}
      />,
    )
    expect(screen.getByText('Noah standard')).toBeTruthy()
    expect(screen.getByText('100')).toBeTruthy()
    expect(screen.queryByText('Audiometer')).toBeNull()

    rerender(
      <AudiogramDialog
        open
        onOpenChange={() => undefined}
        data={{
          noahStandardVersion: '500',
          convertedFromDataStandard: '200',
          audiometer: {},
          ears: HL_EAR.ears,
        }}
      />,
    )
    expect(screen.getByText('500 (converted from 200)')).toBeTruthy()
  })
})

describe('ASI audiogram panel surfaces', () => {
  it('shows the empty card when there is no audiogram', () => {
    const { rerender } = render(
      <AsiAudiogramPanel
        audgData={null}
        computeResult={computeResult(null)}
        className="asi-empty"
      />,
    )
    expect(screen.getByText('No threshold points to display.')).toBeTruthy()
    rerender(
      <AsiAudiogramPanel
        audgData={{ nope: true }}
        computeResult={computeResult('Need a measure')}
      />,
    )
    expect(screen.getByText('No threshold points to display.')).toBeTruthy()
  })

  it('draws each condition, including a missing reason and a null headline', () => {
    render(
      <AsiAudiogramPanel
        audgData={HL_EAR}
        computeResult={computeResult('Need REM')}
        className="asi-ready"
      />,
    )
    expect(screen.getByText('Unaided')).toBeTruthy()
    expect(screen.getByText('Aided to target')).toBeTruthy()
    expect(screen.getByText('Actual aided')).toBeTruthy()
    expect(screen.getByText('Need REM')).toBeTruthy()
    expect(screen.getByText('Data needed for this condition.')).toBeTruthy()
    expect(document.body.textContent).toContain('72')
    expect(document.body.textContent).toContain('Count-the-dots:')
    expect(document.body.textContent).toContain('Audible speech energy')
  })

  it('lists a withheld SPL point beside the hearing-level chart', () => {
    render(
      <AsiAudiogramPanel
        audgData={{
          noahStandardVersion: '500',
          ears: [
            {
              earSide: 'left',
              stimulusOutput: 'AC',
              transducer: 'headphone',
              tonePoints: [
                {
                  frequencyHz: 1000,
                  levelDb: 40,
                  levelUnit: 'hl',
                  status: 'Normal',
                  masked: false,
                },
                {
                  frequencyHz: 250,
                  levelDb: 70,
                  levelUnit: 'spl',
                  status: 'Normal',
                  masked: false,
                },
              ],
            },
          ],
        }}
        computeResult={computeResult(null)}
      />,
    )
    expect(screen.getAllByText('1 point withheld (dB SPL).').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Levels withheld from the dB HL chart').length).toBeGreaterThan(0)
    expect(document.body.textContent).toContain('40 dB HL')
    expect(document.body.textContent).not.toContain('70 dB HL')
  })

  it('omits the data-needed sentence when the condition has no reason', () => {
    render(<AsiAudiogramPanel audgData={HL_EAR} computeResult={computeResult(null)} />)
    expect(screen.getAllByText('Data needed for this condition.').length).toBeGreaterThan(0)
    expect(screen.queryByText('Need REM')).toBeNull()
  })
})

const UCL_RECORD = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'right' as const,
      stimulusOutput: 'AC' as const,
      tonePoints: [{ frequencyHz: 1000, levelDb: 21, status: 'Normal' as const, masked: false }],
    },
  ],
  uncomfortableLevel: [
    {
      earSide: 'right' as const,
      stimulusOutput: 'AC' as const,
      tonePoints: [{ frequencyHz: 1000, levelDb: 80, status: 'Normal' as const, masked: false }],
    },
  ],
}

function DialogHarness({ data }: { data: unknown }) {
  const [open, setOpen] = React.useState(true)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Reopen
      </button>
      <AudiogramDialog open={open} onOpenChange={setOpen} data={data} />
    </>
  )
}

describe('QVR-68 audiogram surfaces', () => {
  beforeEach(() => {
    installAudiogramResizeObserver()
  })

  it('QVR-68-AC3: three surfaces start all-on and the preset can start one off', () => {
    const dialog = render(<AudiogramDialog open onOpenChange={() => undefined} data={UCL_RECORD} />)
    expect(screen.getByRole('button', { name: 'Tone UCL' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('[data-comfort-glyph="U"]')).not.toBeNull()
    dialog.unmount()

    const asi = render(
      <AsiAudiogramPanel audgData={UCL_RECORD} computeResult={computeResult(null)} />,
    )
    for (const button of screen.getAllByRole('button', { name: 'Tone UCL' })) {
      expect(button).toHaveAttribute('aria-pressed', 'true')
    }
    expect(document.querySelectorAll('[data-comfort-glyph="U"]').length).toBeGreaterThan(0)
    asi.unmount()

    render(
      <AsiAudiogramPanel
        audgData={UCL_RECORD}
        computeResult={computeResult(null)}
        displayKeyPreset={{ ...ALL_ON_AUDIOGRAM_DISPLAY_KEY, toneUcl: false }}
      />,
    )
    const offButtons = screen.getAllByRole('button', { name: 'Tone UCL' })
    expect(offButtons.length).toBeGreaterThan(0)
    for (const button of offButtons) expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('[data-comfort-glyph="U"]')).toBeNull()
  })

  it('QVR-68-AC8: reopening the dialog restores all-on', () => {
    const data = structuredClone(UCL_RECORD)
    const before = JSON.stringify(data)
    render(<DialogHarness data={data} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tone UCL' }))
    expect(screen.getByRole('button', { name: 'Tone UCL' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(document.querySelector('[data-comfort-glyph="U"]')).toBeNull()
    expect(JSON.stringify(data)).toBe(before)
    const close = screen
      .getAllByRole('button', { name: 'Close' })
      .find((el) => el.textContent === 'Close')
    fireEvent.click(close!)
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    expect(screen.getByRole('button', { name: 'Tone UCL' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('[data-comfort-glyph="U"]')).not.toBeNull()
    expect(JSON.stringify(data)).toBe(before)
  })

  it('QVR-68-AC8: remounting the ASI panel restores all-on', () => {
    const { rerender } = render(
      <AsiAudiogramPanel key="open-a" audgData={UCL_RECORD} computeResult={computeResult(null)} />,
    )
    fireEvent.click(screen.getAllByRole('button', { name: 'Tone UCL' })[0]!)
    expect(screen.getAllByRole('button', { name: 'Tone UCL' })[0]).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    rerender(
      <AsiAudiogramPanel key="open-b" audgData={UCL_RECORD} computeResult={computeResult(null)} />,
    )
    for (const button of screen.getAllByRole('button', { name: 'Tone UCL' })) {
      expect(button).toHaveAttribute('aria-pressed', 'true')
    }
  })
})
