import { fireEvent, render, screen, within } from '@testing-library/react'
import type {
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexConditionResult,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { parseAudgData } from '../../audiogram/audg-data.js'
import { AsiAudiogramPanel, buildAsiConditionChartSeries } from '../asi-audiogram-panel.js'

function makeCondition(partial: {
  key: 'unaided' | 'aidedToTarget' | 'actualAided'
  label: string
  available: boolean
  percent: number | null
  conditionThresholdsHl?: ArrowSpeechIndexConditionResult['conditionThresholdsHl']
  plotCoordinates?: ArrowSpeechIndexConditionResult['plotCoordinates']
}): ArrowSpeechIndexConditionResult {
  return {
    key: partial.key,
    label: partial.label,
    available: partial.available,
    dataNeededReason: partial.available
      ? null
      : 'Required data is not available for this condition.',
    perEar: {
      left: { percent: partial.percent, strictSiiPercent: null, coverage: 1, bands: [] },
      right: { percent: null, strictSiiPercent: null, coverage: 0, bands: [] },
    },
    binaural: {
      percent: partial.percent,
      strictSiiPercent: null,
      coverage: partial.available ? 1 : 0,
    },
    conditionThresholdsHl: partial.conditionThresholdsHl,
    plotCoordinates: partial.plotCoordinates,
  }
}

describe('AsiAudiogramPanel', () => {
  it('QVR-75-AC9: names the stored conversion source', () => {
    const audg = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left' as const,
          stimulusOutput: 'AC' as const,
          transducer: 'insert' as const,
          tonePoints: [
            {
              frequencyHz: 4000,
              levelDb: 70,
              levelUnit: 'spl' as const,
              status: 'Normal' as const,
              masked: false,
              hearingLevelDbConverted: 26,
              conversion: {
                source: 'ansi_s3_6' as const,
                edition: 'ansi_s3_6_2025' as const,
                tableId: 'stub_not_a_standard',
                tableVersion: '0.0.0-stub',
                lookup: { frequencyHz: 4000, transducer: 'insert' as const },
              },
            },
          ],
        },
      ],
    }

    const computeResult = {
      conditions: {
        unaided: makeCondition({ key: 'unaided', label: 'Unaided', available: true, percent: 50 }),
        aidedToTarget: makeCondition({
          key: 'aidedToTarget',
          label: 'Aided to target',
          available: false,
          percent: null,
        }),
        actualAided: makeCondition({
          key: 'actualAided',
          label: 'Actual aided',
          available: false,
          percent: null,
        }),
      },
    } as unknown as ArrowSpeechIndexComputeResponse

    render(<AsiAudiogramPanel audgData={audg} computeResult={computeResult} />)
    expect(document.body.textContent).toContain('26 dB HL')
    expect(document.body.textContent).toContain('ANSI S3.6-2025')
    expect(document.body.textContent).toContain('converted from dB SPL')

    fireEvent.click(screen.getByRole('button', { name: 'About count-the-dots overlay' }))
    expect(screen.getByText(/ANSI S3\.6-2025, or ISO 389-7:2019/i)).toBeTruthy()
  })

  it('QVR-75-AC9: popover matches the AC19 decision', () => {
    const audg = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [{ frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false }],
        },
      ],
    }
    const computeResult = {
      conditions: {
        unaided: makeCondition({ key: 'unaided', label: 'Unaided', available: true, percent: 55 }),
        aidedToTarget: makeCondition({
          key: 'aidedToTarget',
          label: 'Aided to target',
          available: false,
          percent: null,
        }),
        actualAided: makeCondition({
          key: 'actualAided',
          label: 'Actual aided',
          available: false,
          percent: null,
        }),
      },
    } as unknown as ArrowSpeechIndexComputeResponse

    render(<AsiAudiogramPanel audgData={audg} computeResult={computeResult} />)
    fireEvent.click(screen.getByRole('button', { name: 'About count-the-dots overlay' }))

    expect(
      screen.getByText(
        /the red and blue O\/X marks are the patient's actual audiogram\. On the aided charts, the gray marks are a simulation/i,
      ),
    ).toBeTruthy()
  })

  it('QVR-75-AC19: every chart plots the actual audiogram (41) and the aided charts add a gray simulation (23, 62)', () => {
    const audgData = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'headphone',
          hearingInstrumentCondition: 'Unaided',
          tonePoints: [{ frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false }],
        },
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          transducer: 'insert',
          hearingInstrumentCondition: 'Aided',
          tonePoints: [{ frequencyHz: 1000, levelDb: 62, status: 'Normal', masked: false }],
        },
      ],
    }

    const computeResult = {
      conditions: {
        unaided: makeCondition({
          key: 'unaided',
          label: 'Unaided',
          available: true,
          percent: 48,
          conditionThresholdsHl: {
            left: [{ frequencyHz: 1000, levelDbHl: 41, source: 'measured' }],
            right: [],
          },
        }),
        aidedToTarget: makeCondition({
          key: 'aidedToTarget',
          label: 'Aided to target',
          available: true,
          percent: 88,
          conditionThresholdsHl: {
            left: [{ frequencyHz: 1000, levelDbHl: 23, source: 'measured' }],
            right: [],
          },
        }),
        actualAided: makeCondition({
          key: 'actualAided',
          label: 'Actual aided',
          available: true,
          percent: 31,
          // Exercise fallback to aided clinical ear (62 dB HL) when server conditionThresholdsHl is absent
        }),
      },
    } as unknown as ArrowSpeechIndexComputeResponse

    const { container } = render(
      <AsiAudiogramPanel audgData={audgData} computeResult={computeResult} />,
    )

    const unaidedCard = container.querySelector(
      '[data-asi-condition-card="unaided"]',
    ) as HTMLElement
    const targetCard = container.querySelector(
      '[data-asi-condition-card="aidedToTarget"]',
    ) as HTMLElement
    const actualCard = container.querySelector(
      '[data-asi-condition-card="actualAided"]',
    ) as HTMLElement

    expect(within(unaidedCard).getByText('41 dB HL')).toBeTruthy()
    expect(within(unaidedCard).queryByText('62 dB HL')).toBeNull()

    // Actual audiogram stays on the aided charts; the simulation is the extra gray series.
    expect(within(targetCard).getByText('41 dB HL')).toBeTruthy()
    expect(within(targetCard).getByText('23 dB HL')).toBeTruthy()
    expect(within(targetCard).getAllByText(/simulated\)/).length).toBeGreaterThan(0)

    expect(within(actualCard).getByText('41 dB HL')).toBeTruthy()
    expect(within(actualCard).getByText('62 dB HL')).toBeTruthy()
    expect(within(actualCard).getAllByText(/simulated\)/).length).toBeGreaterThan(0)
    expect(within(unaidedCard).queryByText(/simulated\)/)).toBeNull()
  })

  it('QVR-75-AC19: colored series are the actual audiogram on every chart and gray series are the aided simulation', () => {
    const audg = parseAudgData({
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          hearingInstrumentCondition: 'Unaided',
          tonePoints: [{ frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false }],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          hearingInstrumentCondition: 'Unaided',
          tonePoints: [{ frequencyHz: 1000, levelDb: 45, status: 'Normal', masked: false }],
        },
      ],
    })!

    const unaidedSeries = buildAsiConditionChartSeries({
      conditionKey: 'unaided',
      audg,
      conditionResult: makeCondition({
        key: 'unaided',
        label: 'Unaided',
        available: true,
        percent: 50,
      }),
    })
    const targetSeries = buildAsiConditionChartSeries({
      conditionKey: 'aidedToTarget',
      audg,
      conditionResult: makeCondition({
        key: 'aidedToTarget',
        label: 'Aided to target',
        available: true,
        percent: 85,
        conditionThresholdsHl: {
          left: [{ frequencyHz: 1000, levelDbHl: 24, source: 'measured' }],
          right: [],
        },
      }),
    })
    const actualSeries = buildAsiConditionChartSeries({
      conditionKey: 'actualAided',
      audg,
      conditionResult: makeCondition({
        key: 'actualAided',
        label: 'Actual aided',
        available: true,
        percent: 70,
        conditionThresholdsHl: {
          left: [{ frequencyHz: 1000, levelDbHl: 31, source: 'measured' }],
          right: [],
        },
      }),
    })

    expect(unaidedSeries).not.toBe(targetSeries)
    expect(unaidedSeries).not.toBe(actualSeries)
    expect(targetSeries).not.toBe(actualSeries)

    // Colored (red/blue) series are the actual audiogram, not the simulation.
    expect(targetSeries[0]?.earSide).toBe('left')
    expect(targetSeries[0]?.points[0]?.levelDb).toBe(41)
    expect(targetSeries[0]?.color).toBe('#0000FF')
    expect(targetSeries[0]?.muted).toBeFalsy()
    expect(targetSeries[1]?.earSide).toBe('right')
    expect(targetSeries[1]?.points[0]?.levelDb).toBe(45)
    expect(targetSeries[1]?.color).toBe('#FF0000')
    expect(targetSeries[1]?.muted).toBeFalsy()
    // Gray series is the hearing-aid simulation.
    expect(targetSeries[2]?.label).toContain('(aided to target, simulated)')
    expect(targetSeries[2]?.points[0]?.levelDb).toBe(24)
    expect(targetSeries[2]?.muted).toBe(true)
    expect(targetSeries[2]?.color).toBe('#64748b')
    expect(targetSeries).toHaveLength(3)

    expect(actualSeries[0]?.points[0]?.levelDb).toBe(41)
    expect(actualSeries[0]?.color).toBe('#0000FF')
    expect(actualSeries[2]?.points[0]?.levelDb).toBe(31)
    expect(actualSeries[2]?.muted).toBe(true)
    // No colored series carries a simulated value.
    expect(
      [...targetSeries, ...actualSeries]
        .filter((s) => !s.muted)
        .flatMap((s) => s.points.map((p) => p.levelDb)),
    ).not.toContain(24)

    // When audg is null, unaided falls back to conditionThresholdsHl or []
    const serverOnlyUnaided = buildAsiConditionChartSeries({
      conditionKey: 'unaided',
      audg: null,
      conditionResult: makeCondition({
        key: 'unaided',
        label: 'Unaided',
        available: true,
        percent: 50,
        conditionThresholdsHl: {
          left: [],
          right: [{ frequencyHz: 2000, levelDbHl: 33, source: 'measured' }],
        },
      }),
    })
    expect(serverOnlyUnaided[0]?.points[0]?.levelDb).toBe(33)
    expect(
      buildAsiConditionChartSeries({
        conditionKey: 'unaided',
        audg: null,
        conditionResult: makeCondition({
          key: 'unaided',
          label: 'Unaided',
          available: false,
          percent: null,
        }),
      }),
    ).toEqual([])
  })

  it('QVR-75-AC19: missing aided gain band yields no dots for that band, and offScale coordinate renders without a new marker', () => {
    const audgData = {
      noahStandardVersion: '500',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 1000, levelDb: 41, status: 'Normal', masked: false },
            { frequencyHz: 2000, levelDb: 50, status: 'Normal', masked: false },
          ],
        },
      ],
    }

    const computeResult = {
      conditions: {
        unaided: makeCondition({ key: 'unaided', label: 'Unaided', available: true, percent: 50 }),
        aidedToTarget: makeCondition({
          key: 'aidedToTarget',
          label: 'Aided to target',
          available: true,
          percent: 80,
          conditionThresholdsHl: {
            left: [{ frequencyHz: 1000, levelDbHl: 25, source: 'measured' }],
            right: [],
          },
          plotCoordinates: {
            bands: [
              {
                bandFrequencyHz: 1000,
                thresholdPoint: { frequencyHz: 1000, levelDbHl: 25, offScale: false },
                dots: [{ frequencyHz: 1000, levelDbHl: -18, audible: false, offScale: true }],
              },
              {
                bandFrequencyHz: 2000,
                thresholdPoint: null,
                dots: [],
              },
            ],
            dots: [{ frequencyHz: 1000, levelDbHl: -18, audible: false, offScale: true }],
            thresholdCurve: [{ frequencyHz: 1000, levelDbHl: 25, offScale: false }],
          },
        }),
        actualAided: makeCondition({
          key: 'actualAided',
          label: 'Actual aided',
          available: false,
          percent: null,
        }),
      },
    } as unknown as ArrowSpeechIndexComputeResponse

    const { container } = render(
      <AsiAudiogramPanel audgData={audgData} computeResult={computeResult} />,
    )
    const targetCard = container.querySelector(
      '[data-asi-condition-card="aidedToTarget"]',
    ) as HTMLElement
    // No new off-scale marker glyph is introduced on this card
    expect(targetCard.querySelector('[data-off-scale-marker]')).toBeNull()
  })
})
