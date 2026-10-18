import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { BullseyeComputeResponse } from '@quiver/types'
import { BullseyeChartsPanel } from '../BullseyeChartsPanel'

const result = {
  highlight: { bandId: null, sign: null, ring: 0, totalError: 0 },
  chart: { rings: 4, breakpoints: [5] },
} as BullseyeComputeResponse

describe('BullseyeChartsPanel level caption', () => {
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
