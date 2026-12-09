import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import { ALL_ON_AUDIOGRAM_DISPLAY_KEY } from '../audiogram-display-key.js'
import { AudiogramMaskingTable } from '../audiogram-masking-table.js'

const MASKED_AUDG: AudgDataV1 = {
  noahStandardVersion: '502',
  ears: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      tonePoints: [
        { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
        {
          frequencyHz: 1000,
          levelDb: 10,
          status: 'Normal',
          masked: false,
          additionalMaskingPoint: { levelDb: 30, maskingLevelDb: 40, status: 'AlwaysResponse' },
        },
        {
          frequencyHz: 2000,
          levelDb: 25,
          status: 'Normal',
          masked: true,
          maskingLevelDb: 20,
          additionalMaskingPoint: { levelDb: 35, maskingLevelDb: 45, status: 'Normal' },
        },
        {
          frequencyHz: 4000,
          levelDb: 30,
          status: 'Normal',
          masked: true,
          maskingLevelDb: 40,
          additionalMaskingPoint: { levelDb: 30, maskingLevelDb: 40, status: 'Normal' },
        },
        { frequencyHz: 0, levelDb: 20, status: 'Normal', masked: true, maskingLevelDb: 30 },
        { frequencyHz: 8000, levelDb: 20, status: 'Normal', masked: true, maskingLevelDb: 250 },
      ],
    },
    {
      earSide: 'unknown',
      stimulusOutput: 'BC',
      transducer: 'bone',
      tonePoints: [
        { frequencyHz: 1000, levelDb: 15, status: 'Normal', masked: true, maskingLevelDb: 35 },
      ],
    },
  ],
  mostComfortableLevel: [
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      tonePoints: [
        { frequencyHz: 1000, levelDb: 60, status: 'Normal', masked: true, maskingLevelDb: 50 },
        { frequencyHz: 2000, levelDb: 70, status: 'NoResponse', masked: true, maskingLevelDb: 55 },
        { frequencyHz: 4000, status: 'DidNotTest', masked: true, maskingLevelDb: 60 },
      ],
    },
  ],
  uncomfortableLevel: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      tonePoints: [
        { frequencyHz: 1000, levelDb: 95, status: 'Normal', masked: true, maskingLevelDb: 70 },
      ],
    },
  ],
}

describe('AudiogramMaskingTable', () => {
  it('renders tone threshold, additional masking, MCL, and UCL masking levels per frequency', () => {
    render(<AudiogramMaskingTable audg={MASKED_AUDG} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />)
    const table = screen.getByRole('table', { name: 'Tone masking levels' })
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent)
    expect(headers).toEqual(['Masking (dB HL)', '1000', '2000', '4000'])

    const rows = within(table).getAllByRole('row').slice(1)
    const cellsByRow: Record<string, string[]> = {}
    for (const row of rows) {
      const label = row.querySelector('th')?.textContent ?? ''
      cellsByRow[label] = [...row.querySelectorAll('td')].map((td) => td.textContent ?? '')
    }

    expect(cellsByRow['Right AC, headphone']).toEqual(['40', '20 / 45', '40'])
    expect(cellsByRow['Ear 1 BC']).toEqual(['35', '—', '—'])
    expect(cellsByRow['Right AC, headphone MCL']).toEqual(['50', '55', '60'])
    expect(cellsByRow['Left AC, headphone UCL']).toEqual(['70', '—', '—'])
  })

  it('respects displayKey toggles (masking, toneMcl, toneUcl, noResponse, statusMarkers) and hides when empty', () => {
    const { container, rerender } = render(
      <AudiogramMaskingTable
        audg={MASKED_AUDG}
        displayKey={{ ...ALL_ON_AUDIOGRAM_DISPLAY_KEY, masking: false }}
      />,
    )
    expect(container.querySelector('table')).toBeNull()

    rerender(
      <AudiogramMaskingTable
        audg={MASKED_AUDG}
        displayKey={{
          ...ALL_ON_AUDIOGRAM_DISPLAY_KEY,
          toneUcl: false,
          noResponse: false,
          statusMarkers: false,
        }}
      />,
    )
    const table = screen.getByRole('table', { name: 'Tone masking levels' })
    expect(table.textContent).not.toContain('UCL')
    expect(table.textContent).not.toContain('55')
    expect(table.textContent).not.toContain('60')

    rerender(
      <AudiogramMaskingTable
        audg={{
          noahStandardVersion: '500',
          ears: [
            {
              earSide: 'right',
              stimulusOutput: 'AC',
              tonePoints: [{ frequencyHz: 1000, levelDb: 20, status: 'Normal', masked: false }],
            },
          ],
        }}
        displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY}
      />,
    )
    expect(container.querySelector('table')).toBeNull()
  })
})
