import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { AudgDataV1 } from '@quiver/types'
import { hasPlottableAudiogram } from '../audg-data.js'
import { ALL_ON_AUDIOGRAM_DISPLAY_KEY, presentAudiogramEntries } from '../audiogram-display-key.js'
import { isDisplayableSpeechSection } from '../audiogram-retained-measures.js'
import { AudiogramSpeechTable } from '../audiogram-speech-table.js'

function rowHeaders(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('th')?.textContent ?? '')
}

function rowTextByHeader(table: HTMLElement): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const row of within(table).getAllByRole('row').slice(1)) {
    const header = row.querySelector('th')?.textContent ?? ''
    result[header] = [...row.querySelectorAll('td')].map((cell) => cell.textContent ?? '')
  }
  return result
}

describe('AudiogramSpeechTable', () => {
  it('QVR-273: separates AC headphone, AC insert, BC, ear-specific SF, and aided vs unaided speech rows', () => {
    const audg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [],
      speechReception: [
        {
          earSide: 'right',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 15 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 5 }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 10 }],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 50, scorePercent: 90 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 50, scorePercent: 80 }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 50, scorePercent: 100 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 45, scorePercent: 96 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'BC',
          transducer: 'bone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 60, scorePercent: 40 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'BC',
          transducer: 'bone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 60, scorePercent: 30 }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'BC',
          transducer: 'bone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 60, scorePercent: 50 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 90, scorePercent: 30 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'Aided1',
          points: [{ stimulusLevelDb: 60, scorePercent: 100 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'Aided1',
          points: [{ stimulusLevelDb: 60, scorePercent: 90 }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'Aided1',
          points: [{ stimulusLevelDb: 60, scorePercent: 80 }],
        },
      ],
      speechMostComfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 70 }],
        },
      ],
      speechUncomfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'UnAided',
          points: [{ stimulusLevelDb: 110 }],
        },
      ],
      weber: {
        earSide: 'binaural',
        points: [{ frequencyHz: 1000, lateralization: 'midline' }],
      },
    }

    render(<AudiogramSpeechTable audg={audg} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />)
    const table = screen.getByRole('table', { name: 'Speech results' })

    expect(rowHeaders(table)).toEqual([
      'Right AC, headphone',
      'Left AC, headphone',
      'Binaural AC, headphone',
      'Right AC, insert',
      'Right BC',
      'Left BC',
      'Binaural BC',
      'Right SF',
      'Left SF',
      'Binaural SF',
      'Binaural',
      'Right SF (aided)',
      'Left SF (aided)',
      'Binaural SF (aided)',
    ])

    const cells = rowTextByHeader(table)
    // Right AC headphone shares one row across Speech discrimination, MCL, and UCL without merging BC.
    expect(cells['Right AC, headphone']).toEqual(['—', '90 at 50', '70', '110', '—'])
    expect(cells['Right BC']).toEqual(['—', '40 at 60', '—', '—', '—'])
    expect(cells['Binaural AC, headphone']).toEqual(['—', '100 at 50', '—', '—', '—'])
    expect(cells['Binaural BC']).toEqual(['—', '50 at 60', '—', '—', '—'])
    expect(cells['Right SF']).toEqual(['15', '30 at 90', '—', '—', '—'])
    expect(cells['Left SF']).toEqual(['5', '—', '—', '—', '—'])
    expect(cells['Binaural SF']).toEqual(['10', '—', '—', '—', '—'])
    expect(cells['Right SF (aided)']).toEqual(['—', '100 at 60', '—', '—', '—'])
    expect(cells['Left SF (aided)']).toEqual(['—', '90 at 60', '—', '—', '—'])
    expect(cells['Binaural SF (aided)']).toEqual(['—', '80 at 60', '—', '—', '—'])
    expect(cells['Binaural']).toEqual(['—', '—', '—', '—', '1000 Midline'])
  })

  it('QVR-274: excludes Unknown and NoSignalOutput placeholder speech slots while keeping non-placeholder OTHER outputs', () => {
    const phantomOnly: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [],
      speechReception: [
        {
          earSide: 'unknown',
          stimulusOutput: 'OTHER',
          conditions: { StimulusSignalOutput: 'Unknown' },
          points: [{ stimulusLevelDb: 0 }],
        },
        {
          earSide: 'unknown',
          conditions: { stimulusSignalOutput: 'NoSignalOutput' },
          points: [{ stimulusLevelDb: 0 }],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'unknown',
          stimulusOutput: 'OTHER',
          conditions: { StimulusSignalOutput: ' Unknown ' },
          points: [{ stimulusLevelDb: 0, scorePercent: 0 }],
        },
      ],
    }

    expect(isDisplayableSpeechSection(phantomOnly.speechReception![0]!)).toBe(false)
    expect(isDisplayableSpeechSection(phantomOnly.speechReception![1]!)).toBe(false)
    expect(isDisplayableSpeechSection(phantomOnly.speechDiscrimination![0]!)).toBe(false)
    expect(hasPlottableAudiogram(phantomOnly)).toBe(false)
    expect(presentAudiogramEntries(phantomOnly)).toMatchObject({
      srt: false,
      speechDiscrimination: false,
    })

    const { container } = render(
      <AudiogramSpeechTable audg={phantomOnly} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />,
    )
    expect(container.querySelector('table')).toBeNull()

    const realVendorOther = {
      earSide: 'left' as const,
      stimulusOutput: 'OTHER' as const,
      conditions: { StimulusSignalOutput: 'VendorCustomTransducer' },
      points: [{ stimulusLevelDb: 55, scorePercent: 92 }],
    }
    expect(isDisplayableSpeechSection(realVendorOther)).toBe(true)

    const mixed: AudgDataV1 = {
      ...phantomOnly,
      speechDiscrimination: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          points: [{ scorePercent: 88 }, { stimulusLevelDb: 45 }, {}],
        },
        realVendorOther,
        ...phantomOnly.speechDiscrimination!,
      ],
    }
    render(<AudiogramSpeechTable audg={mixed} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />)
    const table = screen.getByRole('table', { name: 'Speech results' })
    expect(rowHeaders(table)).toEqual(['Right AC, headphone', 'Left'])
    expect(rowTextByHeader(table)['Right AC, headphone']).toEqual(['88, 45, —'])
    expect(rowTextByHeader(table)['Left']).toEqual(['92 at 55'])
  })

  it('orders plain ear rows Right, Left, Binaural, then unknown Ear N fallback', () => {
    const audg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [],
      speechReception: [
        { earSide: 'unknown', points: [{ stimulusLevelDb: 30 }] },
        { earSide: 'binaural', points: [{ stimulusLevelDb: 25 }] },
        { earSide: 'left', points: [{ stimulusLevelDb: 20 }] },
        { earSide: 'right', points: [{ stimulusLevelDb: 15 }] },
        { earSide: 'unknown', points: [{ stimulusLevelDb: 35 }] },
      ],
    }

    render(<AudiogramSpeechTable audg={audg} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />)
    const table = screen.getByRole('table', { name: 'Speech results' })
    expect(rowHeaders(table)).toEqual(['Right', 'Left', 'Binaural', 'Ear 1', 'Ear 5'])
  })
})
