import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AudiogramDialog } from '../audiogram-dialog.js'
import { AudiogramChart } from '../audiogram-chart.js'
import { AudiogramNearestTooltip } from '../audiogram-nearest-tooltip.js'
import { parseAudgData, toChartSeries, withheldLevelNote, withheldSplRows } from '../audg-data.js'
import { AsiAudiogramPanel } from '../../arrowSpeechIndex/asi-audiogram-panel.js'

const SPL_AND_HL = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'left' as const,
      stimulusOutput: 'AC' as const,
      tonePoints: [
        {
          frequencyHz: 1000,
          levelDb: 55,
          levelUnit: 'spl' as const,
          status: 'Normal',
          masked: false,
        },
        {
          frequencyHz: 2000,
          levelDb: 40,
          levelUnit: 'hl' as const,
          status: 'Normal',
          masked: false,
        },
      ],
    },
  ],
}

describe('SPL is never drawn as HL', () => {
  it('keeps SPL out of the dB HL table and tooltip, and says dB SPL in the caption', () => {
    const audg = parseAudgData(SPL_AND_HL)!
    const series = toChartSeries(audg)
    const caption = withheldLevelNote(audg)!
    render(<AudiogramChart series={series} caption={caption} withheldSpl={withheldSplRows(audg)} />)

    expect(screen.getByText(caption)).toBeTruthy()
    expect(caption).toContain('dB SPL')
    expect(document.body.textContent).toContain('Intensity (dB HL)')

    const tables = screen.getAllByRole('table')
    const hlTable = tables.find((table) => within(table).queryByText('Level (dB HL)'))
    const splTable = tables.find((table) => within(table).queryByText('Level (dB SPL)'))
    expect(hlTable).toBeTruthy()
    expect(splTable).toBeTruthy()
    expect(within(hlTable!).getByText('2000')).toBeTruthy()
    expect(within(hlTable!).queryByText('1000')).toBeNull()
    expect(within(hlTable!).queryByText('55')).toBeNull()
    expect(within(splTable!).getByText('1000')).toBeTruthy()
    expect(within(splTable!).getByText('55')).toBeTruthy()

    const plotted = series.flatMap((row) => row.points)
    expect(plotted.map((point) => point.frequencyHz)).toEqual([2000])
    const levelDb = plotted[0]!.levelDb
    expect(levelDb).toBe(40)
    if (levelDb == null) throw new Error('plotted point has no hearing level')
    render(
      <AudiogramNearestTooltip
        hit={{
          seriesKey: 'left',
          seriesLabel: 'Left AC',
          earSide: 'left',
          frequencyHz: plotted[0]!.frequencyHz,
          levelDb,
          status: 'Normal',
          masked: false,
        }}
        style={{ left: 0, top: 0 }}
      />,
    )
    expect(screen.getByRole('tooltip').textContent).toContain('2000 Hz · 40 dB HL')
    expect(screen.getByRole('tooltip').textContent).not.toContain('55')
  })

  it('shows the caption for an SPL-only record instead of a blank failure', () => {
    render(
      <AudiogramDialog
        open
        onOpenChange={() => undefined}
        data={{
          noahStandardVersion: '500',
          ears: [
            {
              earSide: 'left',
              stimulusOutput: 'AC',
              tonePoints: [
                {
                  frequencyHz: 1000,
                  levelDb: 55,
                  levelUnit: 'spl',
                  status: 'Normal',
                  masked: false,
                },
              ],
            },
          ],
        }}
      />,
    )
    expect(screen.getByText('1 point withheld (dB SPL).')).toBeTruthy()
    expect(screen.queryByText('No valid audiogram threshold data to display.')).toBeNull()
    expect(document.body.textContent).toContain('Intensity (dB HL)')
  })

  it('explains withheld SPL in the ASI audiogram help', () => {
    render(
      <AsiAudiogramPanel
        audgData={{
          noahStandardVersion: '500',
          ears: [
            {
              earSide: 'left',
              stimulusOutput: 'AC',
              tonePoints: [
                {
                  frequencyHz: 1000,
                  levelDb: 55,
                  levelUnit: 'spl',
                  status: 'Normal',
                  masked: false,
                },
              ],
            },
          ],
        }}
        computeResult={{} as never}
      />,
    )
    expect(screen.getByText('1 point withheld (dB SPL).')).toBeTruthy()
    expect(screen.queryByText('No threshold points to display.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'About count-the-dots overlay' }))
    expect(
      screen.getByText(
        'SPL is labelled and left off the dB HL chart, and an unrecognised unit is left off and out of the score.',
      ),
    ).toBeTruthy()
  })

  it('omits the SPL trace from a private-blob exam and keeps the HL trace', () => {
    // Same ears PRIVATE_SPL_AND_HL_TRACE projects in stimulusSignalOutput.test.ts.
    const audg = parseAudgData({
      noahStandardVersion: '500',
      projectionSource: 'private_blob',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 40, levelUnit: 'spl', status: 'Normal', masked: false },
          ],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 2000, levelDb: 25, levelUnit: 'hl', status: 'Normal', masked: false },
          ],
        },
      ],
    })
    const series = toChartSeries(audg!)
    expect(series.flatMap((row) => row.points.map((point) => point.frequencyHz))).toEqual([2000])
    expect(series.some((row) => row.points.some((point) => point.levelDb === 40))).toBe(false)
  })
})
