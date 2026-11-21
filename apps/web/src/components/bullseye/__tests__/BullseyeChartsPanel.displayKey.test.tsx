import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { BullseyeComputeResponse } from '@quiver/types'
import { ALL_ON_AUDIOGRAM_DISPLAY_KEY } from '@quiver/core-ui/components/audiogram'
import { installAudiogramResizeObserver } from '../../../../../../packages/core-ui/src/components/audiogram/__tests__/installAudiogramResizeObserver'
import { BullseyeChartsPanel } from '../BullseyeChartsPanel'

const result = {
  highlight: { bandId: null, sign: null, ring: 0, totalError: 0 },
  chart: { rings: 4, breakpoints: [5] },
} as BullseyeComputeResponse

const UCL_RECORD = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      tonePoints: [{ frequencyHz: 1000, levelDb: 21, status: 'Normal', masked: false }],
    },
  ],
  uncomfortableLevel: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      tonePoints: [{ frequencyHz: 1000, levelDb: 80, status: 'Normal', masked: false }],
    },
  ],
}

describe('BullseyeChartsPanel audiogram display', () => {
  beforeEach(() => {
    installAudiogramResizeObserver()
  })

  it('QVR-68-AC3: three surfaces start all-on and the preset can start one off', () => {
    const { unmount } = render(<BullseyeChartsPanel audgData={UCL_RECORD} result={result} />)
    expect(screen.getByRole('button', { name: 'Tone UCL' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('[data-comfort-glyph="U"]')).not.toBeNull()
    unmount()

    render(
      <BullseyeChartsPanel
        audgData={UCL_RECORD}
        result={result}
        displayKeyPreset={{ ...ALL_ON_AUDIOGRAM_DISPLAY_KEY, toneUcl: false }}
      />,
    )
    expect(screen.getByRole('button', { name: 'Tone UCL' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(document.querySelector('[data-comfort-glyph="U"]')).toBeNull()
  })
})
