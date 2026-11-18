import type {
  ArrowSpeechIndexBandSource,
  ArrowSpeechIndexIssue,
  ArrowSpeechIndexPreviewResponse,
} from '@quiver/types'

import { SII_OCTAVE_FREQUENCIES } from './asiConfig'
import { SII_THIRD_OCTAVE_FREQUENCIES } from './asiThirdOctaveConfig'
import { hasAudiogramEar, hasRemEar, type AsiExtractedMeasurements } from './asiEngine'
import { toAsiEarFreqMap, toAsiEarSourceMap } from './asiMeasureExtract'

function formatFrequencyLabel(freq: number): string {
  if (freq >= 1000) {
    const khz = freq / 1000
    return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`
  }
  return `${freq} Hz`
}

function coveredFrequencyRange(
  earSources: Record<number, { source: ArrowSpeechIndexBandSource } | undefined>,
  frequencies: readonly number[],
): { minHz: number; maxHz: number } | null {
  let minHz = Infinity
  let maxHz = -Infinity
  for (const freq of frequencies) {
    const source = earSources[freq]?.source
    if (source === 'measured' || source === 'interpolated') {
      minHz = Math.min(minHz, freq)
      maxHz = Math.max(maxHz, freq)
    }
  }
  if (!Number.isFinite(minHz) || !Number.isFinite(maxHz)) return null
  return { minHz, maxHz }
}

function describePartialPrimaryEar(
  earLabel: string,
  audiogramSources: AsiExtractedMeasurements['audiogramPrimary'],
  ear: 'left' | 'right',
): string | null {
  const range = coveredFrequencyRange(audiogramSources[ear], SII_THIRD_OCTAVE_FREQUENCIES)
  if (range == null) return null

  const inRangeMissing: number[] = []
  for (const freq of SII_THIRD_OCTAVE_FREQUENCIES) {
    const source = audiogramSources[ear][freq]?.source ?? 'missing'
    if (source === 'missing' && freq > range.minHz && freq < range.maxHz) {
      inRangeMissing.push(freq)
    }
  }

  if (inRangeMissing.length === 0) return null

  return `${earLabel} ear: audiogram has gaps within the tested range — ${inRangeMissing.map(formatFrequencyLabel).join(', ')} missing. Arrow Speech Index renormalized to available bands; strict ANSI SII may be unavailable.`
}

function describePartialStrictEar(
  earLabel: string,
  audiogramSources: AsiExtractedMeasurements['audiogramStrict'],
  ear: 'left' | 'right',
): string | null {
  const interpolated: number[] = []
  const missing: number[] = []

  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const source = audiogramSources[ear][freq]?.source ?? 'missing'
    if (source === 'interpolated') interpolated.push(freq)
    if (source === 'missing') missing.push(freq)
  }

  if (interpolated.length === 0 && missing.length === 0) return null

  const parts: string[] = []
  if (interpolated.length > 0) {
    parts.push(`${interpolated.map(formatFrequencyLabel).join(', ')} estimated`)
  }
  if (missing.length > 0) {
    parts.push(`${missing.map(formatFrequencyLabel).join(', ')} missing`)
  }

  return `${earLabel} ear: audiogram incomplete for strict ANSI SII — ${parts.join('; ')}.`
}

function describePartialRemEar(
  earLabel: string,
  gainSources:
    | AsiExtractedMeasurements['targetRemPrimary']
    | AsiExtractedMeasurements['actualRemPrimary'],
  ear: 'left' | 'right',
  kind: 'NAL target' | 'actual REIG',
): string | null {
  const range = coveredFrequencyRange(gainSources[ear], SII_THIRD_OCTAVE_FREQUENCIES)
  if (range == null) return null

  const inRangeMissing: number[] = []
  for (const freq of SII_THIRD_OCTAVE_FREQUENCIES) {
    const source = gainSources[ear][freq]?.source ?? 'missing'
    if (source === 'missing' && freq > range.minHz && freq < range.maxHz) {
      inRangeMissing.push(freq)
    }
  }

  if (inRangeMissing.length === 0) return null

  return `${earLabel} ear: ${kind} has gaps within the tested range — ${inRangeMissing.map(formatFrequencyLabel).join(', ')} missing. Aided Arrow Speech Index renormalized to available bands.`
}

export function buildAsiIssues(
  measurements: AsiExtractedMeasurements,
  stillMissingTargets: boolean,
): ArrowSpeechIndexIssue[] {
  const issues: ArrowSpeechIndexIssue[] = []

  const hasAnyAudiogram =
    hasAudiogramEar(measurements.audiogramPrimary, 'left') ||
    hasAudiogramEar(measurements.audiogramPrimary, 'right')

  if (!hasAnyAudiogram) {
    issues.push({
      code: 'missing_audiogram',
      severity: 'error',
      message: 'An audiogram is required to compute Arrow Speech Index scores.',
    })
    return issues
  }

  for (const ear of ['left', 'right'] as const) {
    const earLabel = ear === 'left' ? 'Left' : 'Right'
    if (!hasAudiogramEar(measurements.audiogramPrimary, ear)) continue

    const primaryMsg = describePartialPrimaryEar(earLabel, measurements.audiogramPrimary, ear)
    if (primaryMsg != null) {
      issues.push({
        code: 'partial_frequency',
        severity: 'warning',
        message: primaryMsg,
        condition: 'unaided',
      })
    }

    const strictMsg = describePartialStrictEar(earLabel, measurements.audiogramStrict, ear)
    if (strictMsg != null) {
      issues.push({
        code: 'partial_frequency',
        severity: 'warning',
        message: strictMsg,
        condition: 'unaided',
      })
    }
  }

  const hasAnyRem =
    hasRemEar(measurements.targetRemPrimary, 'left') ||
    hasRemEar(measurements.targetRemPrimary, 'right') ||
    hasRemEar(measurements.actualRemPrimary, 'left') ||
    hasRemEar(measurements.actualRemPrimary, 'right')

  if (!hasAnyRem) {
    issues.push({
      code: 'missing_rem_data',
      severity: 'info',
      message:
        'No REM data in the selected session. Unaided scores are available; aided conditions require a REM session.',
      condition: 'aidedToTarget',
    })
    issues.push({
      code: 'missing_rem_data',
      severity: 'info',
      message:
        'No REM data in the selected session. Unaided scores are available; aided conditions require a REM session.',
      condition: 'actualAided',
    })
  }

  if (stillMissingTargets) {
    issues.push({
      code: 'missing_targets',
      severity: 'error',
      message:
        'No NAL-NL2 target gains at 65 dB SPL were found in the selected REM session or any prior REM on this patient.',
      condition: 'aidedToTarget',
    })
  }

  for (const ear of ['left', 'right'] as const) {
    const earLabel = ear === 'left' ? 'Left' : 'Right'
    let targetCount = 0
    let actualCount = 0
    for (const freq of SII_THIRD_OCTAVE_FREQUENCIES) {
      if (measurements.targetRemPrimary[ear][freq] != null) targetCount++
      if (measurements.actualRemPrimary[ear][freq] != null) actualCount++
    }

    if (!stillMissingTargets && targetCount === 0 && actualCount > 0) {
      issues.push({
        code: 'missing_targets',
        severity: 'error',
        message: `${earLabel} ear: actual REIG present but no NAL targets for aided-to-target.`,
        condition: 'aidedToTarget',
      })
    }

    if (targetCount > 0 && actualCount === 0) {
      issues.push({
        code: 'missing_actual',
        severity: 'warning',
        message: `${earLabel} ear: NAL targets present but no derivable actual REIG for actual-aided.`,
        condition: 'actualAided',
      })
    }

    if (targetCount > 0) {
      const targetMsg = describePartialRemEar(
        earLabel,
        measurements.targetRemPrimary,
        ear,
        'NAL target',
      )
      if (targetMsg != null) {
        issues.push({
          code: 'partial_frequency',
          severity: 'warning',
          message: targetMsg,
          condition: 'aidedToTarget',
        })
      }
    }

    if (actualCount > 0) {
      const actualMsg = describePartialRemEar(
        earLabel,
        measurements.actualRemPrimary,
        ear,
        'actual REIG',
      )
      if (actualMsg != null) {
        issues.push({
          code: 'partial_frequency',
          severity: 'warning',
          message: actualMsg,
          condition: 'actualAided',
        })
      }
    }
  }

  issues.push({
    code: 'cross_level_stimulus',
    severity: 'info',
    message:
      'Unaided and aided REM curves may use different stimulus levels. REIG derivation does not normalize across levels — scores may be affected.',
  })

  return issues
}

export function canComputeAsi(issues: ArrowSpeechIndexIssue[]): boolean {
  if (issues.some((i) => i.code === 'missing_audiogram')) return false
  return true
}

export function buildAsiPreviewResponse(params: {
  measurements: AsiExtractedMeasurements
  stillMissingTargets: boolean
  targetProvenance?: ArrowSpeechIndexPreviewResponse['targetProvenance']
}): ArrowSpeechIndexPreviewResponse {
  const { measurements, stillMissingTargets, targetProvenance } = params
  const issues = buildAsiIssues(measurements, stillMissingTargets)

  const hasAudiogram =
    hasAudiogramEar(measurements.audiogramPrimary, 'left') ||
    hasAudiogramEar(measurements.audiogramPrimary, 'right')

  const hasRemData =
    hasRemEar(measurements.targetRemPrimary, 'left') ||
    hasRemEar(measurements.targetRemPrimary, 'right') ||
    hasRemEar(measurements.actualRemPrimary, 'left') ||
    hasRemEar(measurements.actualRemPrimary, 'right')

  return {
    procedure: {
      standard: 'ANSI S3.5-1997 (R2007)',
      bandProcedure: 'one-third-octave',
      speechLevel: 'normal',
      frequenciesHz: [...SII_THIRD_OCTAVE_FREQUENCIES],
      strictBandProcedure: 'octave',
      strictFrequenciesHz: [...SII_OCTAVE_FREQUENCIES],
      thresholdReference: {
        tableId: 'sii_one_third_octave_unverified',
        verified: false,
      },
    },
    issues,
    canCompute: canComputeAsi(issues),
    hasAudiogram,
    hasRemData,
    inputLevelDbSpl: measurements.signalLevelDbSpl,
    frequencies: [...SII_THIRD_OCTAVE_FREQUENCIES],
    measurements: {
      audiogram: toAsiEarFreqMap(measurements.audiogramPrimary, SII_THIRD_OCTAVE_FREQUENCIES),
      targetRem: toAsiEarFreqMap(measurements.targetRemPrimary, SII_THIRD_OCTAVE_FREQUENCIES),
      actualRem: toAsiEarFreqMap(measurements.actualRemPrimary, SII_THIRD_OCTAVE_FREQUENCIES),
    },
    measurementSources: {
      audiogram: toAsiEarSourceMap(measurements.audiogramPrimary, SII_THIRD_OCTAVE_FREQUENCIES),
      targetRem: toAsiEarSourceMap(measurements.targetRemPrimary, SII_THIRD_OCTAVE_FREQUENCIES),
      actualRem: toAsiEarSourceMap(measurements.actualRemPrimary, SII_THIRD_OCTAVE_FREQUENCIES),
    },
    targetProvenance,
    ...(measurements.audiogramLevelSources != null
      ? { audiogramLevelSources: measurements.audiogramLevelSources }
      : {}),
  }
}
