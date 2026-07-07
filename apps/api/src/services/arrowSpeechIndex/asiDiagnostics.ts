import type { ArrowSpeechIndexIssue, ArrowSpeechIndexPreviewResponse } from '@quiver/types'

import { SII_OCTAVE_FREQUENCIES } from './asiConfig'
import { hasAudiogramEar, hasRemEar, type AsiExtractedMeasurements } from './asiEngine'
import { toAsiEarFreqMap } from './asiMeasureExtract'

export function buildAsiIssues(
  measurements: AsiExtractedMeasurements,
  stillMissingTargets: boolean,
): ArrowSpeechIndexIssue[] {
  const issues: ArrowSpeechIndexIssue[] = []

  const hasAnyAudiogram =
    hasAudiogramEar(measurements.audiogram, 'left') ||
    hasAudiogramEar(measurements.audiogram, 'right')

  if (!hasAnyAudiogram) {
    issues.push({
      code: 'missing_audiogram',
      severity: 'error',
      message: 'An audiogram is required to compute Arrow Speech Index scores.',
    })
    return issues
  }

  const hasAnyRem =
    hasRemEar(measurements.targetRem, 'left') ||
    hasRemEar(measurements.targetRem, 'right') ||
    hasRemEar(measurements.actualRem, 'left') ||
    hasRemEar(measurements.actualRem, 'right')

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
    for (const freq of SII_OCTAVE_FREQUENCIES) {
      if (measurements.targetRem[ear][freq] != null) targetCount++
      if (measurements.actualRem[ear][freq] != null) actualCount++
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
    hasAudiogramEar(measurements.audiogram, 'left') ||
    hasAudiogramEar(measurements.audiogram, 'right')

  const hasRemData =
    hasRemEar(measurements.targetRem, 'left') ||
    hasRemEar(measurements.targetRem, 'right') ||
    hasRemEar(measurements.actualRem, 'left') ||
    hasRemEar(measurements.actualRem, 'right')

  return {
    procedure: {
      standard: 'ANSI S3.5-2007',
      bandProcedure: 'octave',
      speechLevel: 'normal',
      frequenciesHz: [...SII_OCTAVE_FREQUENCIES],
    },
    issues,
    canCompute: canComputeAsi(issues),
    hasAudiogram,
    hasRemData,
    inputLevelDbSpl: measurements.signalLevelDbSpl,
    frequencies: [...SII_OCTAVE_FREQUENCIES],
    measurements: {
      audiogram: toAsiEarFreqMap(measurements.audiogram),
      targetRem: toAsiEarFreqMap(measurements.targetRem),
      actualRem: toAsiEarFreqMap(measurements.actualRem),
    },
    targetProvenance,
  }
}
