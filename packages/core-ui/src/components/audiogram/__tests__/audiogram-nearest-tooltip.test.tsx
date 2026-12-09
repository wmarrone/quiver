import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AudiogramNearestTooltip } from '../audiogram-nearest-tooltip.js'

const baseHit = {
  seriesKey: 'right-AC-0',
  seriesLabel: 'Right AC',
  frequencyHz: 1000,
  levelDb: 40,
  status: 'Normal',
  masked: false,
  earSide: 'right' as const,
}

describe('AudiogramNearestTooltip', () => {
  it('shows a NoResponse level and the words No response', () => {
    const { container } = render(
      <AudiogramNearestTooltip
        hit={{ ...baseHit, levelDb: 95, status: 'No Response' }}
        style={{ left: 0, top: 0 }}
      />,
    )
    expect(container.textContent).toContain('1000 Hz · 95 dB HL')
    expect(container.textContent).toContain('No response')
  })

  it('shows Always response and masking level in dB HL when present', () => {
    const { container } = render(
      <AudiogramNearestTooltip
        hit={{
          ...baseHit,
          levelDb: 30,
          status: 'AlwaysResponse',
          masked: true,
          maskingLevelDb: 40,
        }}
        style={{ left: 0, top: 0 }}
      />,
    )
    expect(container.textContent).toContain('1000 Hz · 30 dB HL')
    expect(container.textContent).toContain('Status: Always response')
    expect(container.textContent).toContain('Masked (40 dB HL)')
  })

  it('shows a non-response status word and a masked flag', () => {
    const { container } = render(
      <AudiogramNearestTooltip
        hit={{ ...baseHit, status: 'CouldNotTest', masked: true }}
        style={{ left: 2, top: 2 }}
      />,
    )
    expect(container.textContent).toContain('1000 Hz · 40 dB HL')
    expect(container.textContent).toContain('Status: CouldNotTest')
    expect(container.textContent).toContain('Masked')
  })

  it('names a status marker and does not present a placeholder as dB HL', () => {
    const { container } = render(
      <AudiogramNearestTooltip
        hit={{ ...baseHit, levelDb: 91, status: 'CouldNotTest', statusLabel: 'CNT' }}
        style={{ left: 1, top: 1 }}
      />,
    )
    expect(container.textContent).toContain('1000 Hz · CNT')
    expect(container.textContent).not.toContain('dB HL')
    expect(container.textContent).not.toContain('91')
  })
})
