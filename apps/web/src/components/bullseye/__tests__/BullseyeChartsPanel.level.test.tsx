import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { BullseyeComputeResponse, BullseyeMeasurementMaps } from '@quiver/types'
import { BullseyeChartsPanel } from '../BullseyeChartsPanel'

const result = {
  highlight: { bandId: null, sign: null, ring: 0, totalError: 0 },
  chart: { rings: 4, breakpoints: [5] },
} as BullseyeComputeResponse

const highlighted = {
  highlight: { bandId: 'mid', sign: 'over', ring: 1, totalError: 3 },
  chart: { rings: 4, breakpoints: [5, 10] },
} as BullseyeComputeResponse

const HL = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
    },
  ],
}

describe('BullseyeChartsPanel level caption', () => {
  it('shows the bullseye chart, a hearing-level audiogram, and a highlight', () => {
    const { container } = render(
      <BullseyeChartsPanel audgData={HL} result={highlighted} isLoading />,
    )
    expect(screen.getByText('Bullseye')).toBeTruthy()
    expect(screen.getByText('Audiogram')).toBeTruthy()
    expect(screen.queryByText('No threshold points to display.')).toBeNull()
    expect(container.querySelector('.opacity-60')).toBeTruthy()
  })

  it('builds the audiogram from simulator measurements when no raw payload is passed', () => {
    const measurements = {
      audiogram: { left: { '1000': 35 }, right: { '2000': 45 } },
      targetRem: { left: {}, right: {} },
      actualRem: { left: {}, right: {} },
    } satisfies BullseyeMeasurementMaps
    render(<BullseyeChartsPanel measurements={measurements} result={result} />)
    expect(screen.getByText('Bullseye')).toBeTruthy()
    expect(screen.queryByText('No threshold points to display.')).toBeNull()
  })

  it('shows the empty audiogram when there is no source', () => {
    render(<BullseyeChartsPanel result={result} showBullseyeChart={false} />)
    expect(screen.queryByText('Bullseye')).toBeNull()
    expect(screen.getByText('No threshold points to display.')).toBeTruthy()
  })

  it('leaves the highlight off when only one of band or sign is set', () => {
    render(
      <BullseyeChartsPanel
        audgData={HL}
        result={
          {
            highlight: { bandId: 'low', sign: null, ring: 0, totalError: 0 },
            chart: { rings: 3, breakpoints: [5] },
          } as BullseyeComputeResponse
        }
      />,
    )
    expect(screen.getByText('Bullseye')).toBeTruthy()
  })

  it('shows a withheld SPL caption instead of a blank audiogram', () => {
    render(
      <BullseyeChartsPanel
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
        result={result}
        showBullseyeChart={false}
      />,
    )
    expect(screen.getByText('1 point withheld (dB SPL).')).toBeTruthy()
    expect(screen.queryByText('No threshold points to display.')).toBeNull()
  })
})
