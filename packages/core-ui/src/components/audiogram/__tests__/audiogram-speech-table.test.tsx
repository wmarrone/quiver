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

  it('shows SRT/UCL scores, separates in-noise speech without mislabeling contralateral masking, and labels SDT/SAT/word-list subtypes', () => {
    const audg: AudgDataV1 = {
      noahStandardVersion: '500',
      ears: [],
      speechReception: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          conditions: {
            SpeechThresholdType: 'SRT',
            MaskingSignalType: 'SpeechNoise',
            StimulusSignalOutput: 'InsertPhoneRight',
            MaskingSignalOutput: 'InsertPhoneLeft',
          },
          points: [{ stimulusLevelDb: 50, scorePercent: 50, maskingLevelDb: 40 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          conditions: { SpeechThresholdType: 'SDT' },
          points: [{ stimulusLevelDb: 30, scorePercent: 0 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: { StimulusAuxiliary: 'MultiSyllabicWords' },
          points: [{ stimulusLevelDb: 90, scorePercent: 80 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: { StimulusAuxiliary: 'Numerals' },
          points: [{ stimulusLevelDb: 90, scorePercent: 50 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          conditions: { SpeechThresholdType: 'SAT' },
          points: [{ stimulusLevelDb: 0, scorePercent: 0 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          points: [{ stimulusLevelDb: 30, scorePercent: 0 }],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'NoSignalApplied',
            StimulusSignalOutput: 'AirConductorRight',
            MaskingSignalOutput: 'AirConductorLeft',
            StimulusAuxiliary: 'MonoSyllabicWords',
          },
          points: [{ stimulusLevelDb: 50, scorePercent: 90 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'NoSignalApplied',
            StimulusSignalOutput: 'AirConductorRight',
            MaskingSignalOutput: 'NoSignalOutput',
            StimulusAuxiliary: 'SentenceMaterial',
          },
          points: [{ stimulusLevelDb: 15, scorePercent: 50 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            StimulusSignalOutput: 'AirConductorRight',
            MaskingSignalOutput: 'AirConductorRight',
          },
          points: [{ stimulusLevelDb: 50, scorePercent: 10 }],
        },
        {
          earSide: 'binaural',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            StimulusSignalOutput: 'AirConductorBinaural',
            MaskingSignalOutput: 'NoSignalOutput',
          },
          points: [{ stimulusLevelDb: 50, scorePercent: 0 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          conditions: {
            MaskingSignalType: 'NoSignalApplied',
            StimulusSignalOutput: 'InsertPhoneLeft',
            MaskingSignalOutput: 'InsertPhoneRight',
          },
          points: [{ stimulusLevelDb: 20, scorePercent: 20 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            StimulusSignalOutput: 'InsertPhoneLeft',
            MaskingSignalOutput: 'InsertPhoneRight',
          },
          points: [{ stimulusLevelDb: 30, scorePercent: 30 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'BC',
          transducer: 'bone',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            StimulusSignalOutput: 'BoneConductorLeft',
            MaskingSignalOutput: 'AirConductorRight',
          },
          points: [{ stimulusLevelDb: 25, scorePercent: 50 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'SF',
          transducer: 'sound_field',
          hearingInstrumentCondition: 'Aided1',
          conditions: { SpeechThresholdType: 'SDT' },
          points: [{ stimulusLevelDb: 60, scorePercent: 0 }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          points: [
            { stimulusLevelDb: 20, scorePercent: 0, status: 'NoResponse' },
            { stimulusLevelDb: 40, scorePercent: 68, status: 'Normal' },
          ],
        },
      ],
      speechMostComfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          points: [{ stimulusLevelDb: 25, scorePercent: 0, status: 'NoResponse' }],
        },
      ],
      speechUncomfortableLevel: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          points: [{ stimulusLevelDb: 85, scorePercent: 9 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          points: [{ stimulusLevelDb: 90, scorePercent: 0 }],
        },
      ],
    }

    render(<AudiogramSpeechTable audg={audg} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />)
    const table = screen.getByRole('table', { name: 'Speech results' })
    const cells = rowTextByHeader(table)

    // SRT + SDT separated cleanly with applied masking; SDT omits 0%, while standard SRT shows 0% when SRT column is scored (OtoPad case).
    expect(cells['Right AC, insert']?.[0]).toBe('SRT: 50 (50%, mask 40); SDT: 30')
    expect(cells['Right AC, headphone']?.[0]).toBe('30 (0%)')
    // Multi-syllabic vs Numerals SRT labeled with scores.
    expect(cells['Left AC, headphone']?.[0]).toBe('Multi-syllabic: 90 (80%); Numerals: 90 (50%)')
    // SAT labeled cleanly without bogus 0%.
    expect(cells['Left AC, insert']?.[0]).toBe('SAT: 0')
    // Quiet WRS vs SRS labeled cleanly; ipsilateral, binaural, and paired in-noise get separate (in noise) rows.
    expect(cells['Right AC, headphone']?.[1]).toBe('Mono-syllabic: 90 at 50; Sentences: 50 at 15')
    expect(cells['Right AC, headphone (in noise)']?.[1]).toBe('10 at 50')
    expect(cells['Binaural AC, headphone (in noise)']?.[1]).toBe('0 at 50')
    expect(cells['Left AC, insert']?.[1]).toBe('20 at 20')
    expect(cells['Left AC, insert (in noise)']?.[1]).toBe('30 at 30')
    // Contralateral-masked BC with no quiet partner is NOT falsely labeled (in noise).
    expect(cells['Left BC']?.[1]).toBe('50 at 25')
    expect(cells['Left BC (in noise)']).toBeUndefined()
    // Aided SF SDT omits dummy 0% score; NoResponse speech points format as NR at level / level NR while Normal is omitted.
    expect(cells['Right SF (aided)']?.[1]).toBe('SDT: 60')
    expect(cells['Right AC, insert']?.[1]).toBe('NR at 20, 68 at 40')
    expect(cells['Right AC, insert']?.[2]).toBe('25 NR')
    // Speech UCL shows nonzero score (9%) and omits 0%.
    expect(cells['Right AC, headphone']?.[3]).toBe('85 (9%)')
    expect(cells['Left AC, headphone']?.[3]).toBe('90')
  })

  it('shows applied speech masking, suppresses dummy unmasked levels, renders Format 502 additional speech points, and separates duplicate SD curves', () => {
    const audg: AudgDataV1 = {
      noahStandardVersion: '502',
      ears: [],
      speechReception: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'NoSignalApplied',
            MaskingSignalOutput: 'NoSignalOutput',
            MaskingdBWeighting: 'NodBWeighting',
          },
          points: [{ stimulusLevelDb: 40, maskingLevelDb: 0, status: 'AlwaysResponse' }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            MaskingSignalOutput: 'AirConductorLeft',
            MaskingdBWeighting: 'HL',
          },
          points: [
            {
              stimulusLevelDb: 45,
              maskingLevelDb: 35,
              additionalMaskingPoint: { stimulusLevelDb: 55, maskingLevelDb: 45 },
            },
          ],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'NoSignalApplied',
            MaskingSignalOutput: 'NoSignalOutput',
          },
          points: [{ stimulusLevelDb: 35, maskingLevelDb: 15 }],
        },
      ],
      speechDiscrimination: [
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'insert',
          conditions: {
            MaskingSignalType: 'NoSignalApplied',
            MaskingSignalOutput: 'InsertPhoneLeft',
            MaskingdBWeighting: 'HL',
          },
          points: [
            {
              stimulusLevelDb: 50,
              maskingLevelDb: 60,
              scorePercent: 100,
              status: 'AlwaysResponse',
              additionalMaskingPoint: {
                stimulusLevelDb: 60,
                maskingLevelDb: 80,
                status: 'AlwaysResponse',
              },
            },
          ],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            MaskingSignalOutput: 'AirConductorLeft',
            MaskingdBWeighting: 'HL',
          },
          points: [
            { stimulusLevelDb: 50, maskingLevelDb: 20, scorePercent: 33 },
            { stimulusLevelDb: 60, scorePercent: 100 },
          ],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'SpeechNoise',
            MaskingSignalOutput: 'AirConductorLeft',
            MaskingdBWeighting: 'HL',
          },
          points: [{ stimulusLevelDb: 55, scorePercent: 33 }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          conditions: {
            MaskingSignalType: 'AuxiliarySignal',
            MaskingSignalOutput: 'AirConductorRight',
            MaskingdBWeighting: 'HL',
          },
          points: [{ stimulusLevelDb: 40, maskingLevelDb: 0, scorePercent: 85 }],
        },
      ],
    }

    const { rerender } = render(
      <AudiogramSpeechTable audg={audg} displayKey={ALL_ON_AUDIOGRAM_DISPLAY_KEY} />,
    )
    const table = screen.getByRole('table', { name: 'Speech results' })
    const cells = rowTextByHeader(table)

    // NodBWeighting (Format 100) and NoSignalApplied+NoSignalOutput omit bogus masking; applied masking + add'l show.
    expect(cells['Right AC, headphone']?.[0]).toBe("40, 45 (mask 35), add'l 55 (mask 45)")
    expect(cells['Left AC, headphone']?.[0]).toBe('35')
    // Format 502 speech primary + additional masking point; AlwaysResponse suppressed cleanly.
    expect(cells['Right AC, insert']?.[1]).toBe("100 at 50 (mask 60), add'l 100 at 60 (mask 80)")
    // Duplicate Otosuite-style SD sections separated by semicolon without inventing an (in noise) label.
    expect(cells['Right AC, headphone']?.[1]).toBe('33 at 50 (mask 20), 100 at 60; 33 at 55')
    // Maestro-style 0 dB real applied masking is shown.
    expect(cells['Left AC, headphone']?.[1]).toBe('85 at 40 (mask 0)')

    // Turning masking off hides inline (mask ...) tags and add'l speech entries.
    rerender(
      <AudiogramSpeechTable
        audg={audg}
        displayKey={{ ...ALL_ON_AUDIOGRAM_DISPLAY_KEY, masking: false }}
      />,
    )
    const unmasked = rowTextByHeader(screen.getByRole('table', { name: 'Speech results' }))
    expect(unmasked['Right AC, insert']?.[1]).toBe('100 at 50')
    expect(unmasked['Right AC, headphone']?.[0]).toBe('40, 45')
  })
})
