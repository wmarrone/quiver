import { describe, expect, it } from 'vitest'
import { buildAsiIssues, canComputeAsi, buildAsiPreviewResponse } from '../asiDiagnostics'
import { computeArrowSpeechIndex, prototypeAsiMeasurements } from '../asiEngine'

describe('asiEngine', () => {
  it('computes all three conditions with binaural headline', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({
      measurements,
      stillMissingTargets: false,
    })

    const result = computeArrowSpeechIndex({ measurements, preview })

    expect(result.conditions.unaided.available).toBe(true)
    expect(result.conditions.unaided.perEar.left.percent).not.toBeNull()
    expect(result.conditions.unaided.binaural.percent).not.toBeNull()

    expect(result.conditions.aidedToTarget.available).toBe(true)
    expect(result.conditions.actualAided.available).toBe(true)

    const unaidedLeft = result.conditions.unaided.perEar.left.percent!
    const targetLeft = result.conditions.aidedToTarget.perEar.left.percent!
    const actualLeft = result.conditions.actualAided.perEar.left.percent!
    expect(targetLeft).toBeGreaterThan(unaidedLeft)
    expect(actualLeft).toBeGreaterThan(unaidedLeft)
  })

  it('binaural headline uses better-ear glimpsing when both ears present', () => {
    const measurements = prototypeAsiMeasurements()
    const preview = buildAsiPreviewResponse({ measurements, stillMissingTargets: false })
    const result = computeArrowSpeechIndex({ measurements, preview })

    const unaided = result.conditions.unaided
    const left = unaided.perEar.left.percent!
    const right = unaided.perEar.right.percent!
    const binaural = unaided.binaural.percent!

    expect(binaural).toBeGreaterThanOrEqual(Math.min(left, right))
    expect(binaural).toBeLessThanOrEqual(Math.max(left, right) + 0.1)
  })
})

describe('asiDiagnostics', () => {
  it('requires audiogram for compute', () => {
    const measurements = prototypeAsiMeasurements()
    measurements.audiogram = { left: {}, right: {} }
    const issues = buildAsiIssues(measurements, false)
    expect(canComputeAsi(issues)).toBe(false)
    expect(issues.some((i) => i.code === 'missing_audiogram')).toBe(true)
  })

  it('allows unaided when REM is missing', () => {
    const measurements = prototypeAsiMeasurements()
    measurements.targetRem = { left: {}, right: {} }
    measurements.actualRem = { left: {}, right: {} }
    const issues = buildAsiIssues(measurements, false)
    expect(canComputeAsi(issues)).toBe(true)
    expect(issues.some((i) => i.code === 'missing_rem_data')).toBe(true)
  })
})
