import type { BullseyeIssue } from '@quiver/types'

import { BULLSEYE_FREQUENCIES } from './bullseyeConfig'
import type { BullseyeExtractedMeasurements } from './bullseyeMeasureExtract'

export function buildBullseyeIssues(
  measurements: BullseyeExtractedMeasurements | null,
  stillMissingTargets: boolean,
): BullseyeIssue[] {
  if (measurements == null) {
    return [
      {
        code: 'missing_rem_data',
        severity: 'error',
        message:
          'No plottable REM data. Need at least one NAL target gain or actual REIG value at standard frequencies.',
      },
    ]
  }

  const issues: BullseyeIssue[] = []

  if (stillMissingTargets) {
    issues.push({
      code: 'missing_targets',
      severity: 'error',
      message:
        'No NAL-NL2 target gains at 65 dB SPL were found in the selected REM session or any prior REM on this patient.',
    })
  }

  for (const ear of ['left', 'right'] as const) {
    const earLabel = ear === 'left' ? 'Left' : 'Right'
    let targetCount = 0
    let actualCount = 0
    let pairedCount = 0
    for (const freq of BULLSEYE_FREQUENCIES) {
      const target = measurements.targetRem[ear][freq]
      const actual = measurements.actualRem[ear][freq]
      if (target != null) targetCount++
      if (actual != null) actualCount++
      if (target != null && actual != null) pairedCount++
    }

    if (!stillMissingTargets && targetCount === 0 && actualCount > 0) {
      issues.push({
        code: 'missing_targets',
        severity: 'error',
        message: `${earLabel} ear: actual REIG at ${actualCount}/${BULLSEYE_FREQUENCIES.length} frequencies but no NAL targets.`,
      })
    }
    if (targetCount > 0 && actualCount === 0) {
      issues.push({
        code: 'missing_actual',
        severity: 'warning',
        message: `${earLabel} ear: NAL targets at ${targetCount} frequencies but no derivable actual REIG.`,
      })
    }
    if (
      targetCount > 0 &&
      actualCount > 0 &&
      pairedCount < targetCount &&
      pairedCount < actualCount
    ) {
      issues.push({
        code: 'partial_frequency',
        severity: 'warning',
        message: `${earLabel} ear: ${pairedCount} frequencies have both target and actual (${targetCount} targets, ${actualCount} actuals).`,
      })
    }
  }

  return issues
}

export function canComputeBullseye(
  issues: BullseyeIssue[],
  measurements: BullseyeExtractedMeasurements | null,
): boolean {
  if (measurements == null) return false
  if (issues.some((i) => i.severity === 'error')) return false

  for (const ear of ['left', 'right'] as const) {
    for (const freq of BULLSEYE_FREQUENCIES) {
      if (measurements.targetRem[ear][freq] != null && measurements.actualRem[ear][freq] != null) {
        return true
      }
    }
  }
  return false
}
