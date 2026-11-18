import { fireEvent, render, screen } from '@testing-library/react'
import type {
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexConditionResult,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { ArrowSpeechIndexCard } from '../arrow-speech-index-card.js'

function condition(
  key: 'unaided' | 'aidedToTarget' | 'actualAided',
  label: string,
  percent: number | null,
  strictSiiPercent: number | null = null,
  coverage = 1,
): ArrowSpeechIndexConditionResult {
  return {
    key,
    label,
    available: percent != null,
    dataNeededReason: percent == null ? 'REM session required.' : null,
    perEar: {
      left: {
        percent,
        strictSiiPercent,
        coverage,
        bands: [
          {
            frequencyHz: 500,
            audibility: 0.6,
            source: 'measured',
            thresholdSplDb: 40,
            speechSplDb: 50,
            importance: 0.5,
          },
          {
            frequencyHz: 1000,
            audibility: 0.5,
            source: 'interpolated',
            thresholdSplDb: 45,
            speechSplDb: 50,
            importance: 0.5,
          },
          {
            frequencyHz: 2000,
            audibility: null,
            source: 'missing',
            thresholdSplDb: null,
            speechSplDb: 50,
            importance: 0.5,
          },
        ],
      },
      right: {
        percent: null,
        strictSiiPercent: null,
        coverage: 0,
        bands: [],
      },
    },
    binaural: {
      percent,
      strictSiiPercent,
      coverage,
    },
  }
}

describe('ArrowSpeechIndexCard', () => {
  it('QVR-75-AC20: provenance counts render', () => {
    const result = {
      procedure: {
        standard: 'ANSI S3.5-2007',
        bandProcedure: 'one-third-octave',
        speechLevel: 'normal',
        frequenciesHz: [500, 1000, 2000],
        strictBandProcedure: 'octave',
        strictFrequenciesHz: [500, 1000, 2000],
        thresholdReference: {
          tableId: 'sii_one_third_octave_unverified',
          verified: false,
        },
      },
      audiogramLevelSources: {
        measuredHl: 2,
        convertedFromSpl: {
          ansi_s3_6: 2,
          iso_389_7: 1,
          device: 0,
        },
        withheldSpl: 1,
        withheldUnknown: 0,
      },
      conditions: {
        unaided: condition('unaided', 'Unaided', 47.5, 36.4, 0.85),
        aidedToTarget: condition('aidedToTarget', 'Aided to NAL target', 92.8, 90.3, 1),
        actualAided: condition('actualAided', 'Actual aided', null),
      },
    } as unknown as ArrowSpeechIndexComputeResponse

    const { rerender } = render(<ArrowSpeechIndexCard result={result} />)

    expect(
      screen.getAllByText('3 thresholds converted from dB SPL (ANSI S3.6-2025 / ISO 389-7:2019)')
        .length,
    ).toBe(3)
    expect(screen.getAllByText('1 threshold withheld (dB SPL, not convertible)').length).toBe(3)
    expect(
      screen.getAllByText(
        'Hearing level is converted to SPL for this index with a reference table that is pending clinical verification.',
      ).length,
    ).toBe(3)

    // Expand band basis and confirm per-band dB SPL levels are NOT added
    fireEvent.click(screen.getAllByText('Per-ear scores & band basis')[0]!)
    expect(screen.getByText('Measured')).toBeTruthy()
    expect(screen.getByText('Estimated')).toBeTruthy()
    expect(screen.getByText('Missing')).toBeTruthy()
    expect(document.body.textContent).not.toContain('40 dB SPL')

    // Verified reference omits the pending-verification note
    rerender(
      <ArrowSpeechIndexCard
        result={{
          ...result,
          procedure: {
            ...result.procedure,
            thresholdReference: { tableId: 'verified_table', verified: true },
          },
        }}
      />,
    )
    expect(
      screen.queryByText(
        'Hearing level is converted to SPL for this index with a reference table that is pending clinical verification.',
      ),
    ).toBeNull()
  })

  it('QVR-75-AC19: each card shows its own headline', () => {
    const result = {
      procedure: {
        standard: 'ANSI S3.5-2007',
        bandProcedure: 'one-third-octave',
        speechLevel: 'normal',
        frequenciesHz: [1000],
        strictBandProcedure: 'octave',
        strictFrequenciesHz: [1000],
      },
      conditions: {
        unaided: condition('unaided', 'Unaided', 47.5),
        aidedToTarget: condition('aidedToTarget', 'Aided to NAL target', 92.8),
        actualAided: condition('actualAided', 'Actual aided', 63.5),
      },
    } as unknown as ArrowSpeechIndexComputeResponse

    render(<ArrowSpeechIndexCard result={result} />)
    expect(screen.getByText('47.5')).toBeTruthy()
    expect(screen.getByText('92.8')).toBeTruthy()
    expect(screen.getByText('63.5')).toBeTruthy()
  })
})
