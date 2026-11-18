import { render, screen } from '@testing-library/react'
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
  it('QVR-75-AC19: each card shows its own headline', () => {
    const result = {
      procedure: {
        standard: 'ANSI S3.5-1997 (R2007)',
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
