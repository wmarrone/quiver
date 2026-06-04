import { describe, expect, it } from 'vitest'

import { buildBullseyeIssues, canComputeBullseye } from '../bullseyeDiagnostics'
import { prototypeBullseyeMeasurements } from '../bullseyeEngine'

describe('buildBullseyeIssues', () => {
  it('reports missing rem data when extract is null', () => {
    const issues = buildBullseyeIssues(null, false)
    expect(issues).toHaveLength(1)
    expect(issues[0]!.code).toBe('missing_rem_data')
  })

  it('reports missing targets when stillMissingTargets', () => {
    const m = prototypeBullseyeMeasurements()
    const issues = buildBullseyeIssues(m, true)
    expect(issues.some((i) => i.code === 'missing_targets')).toBe(true)
    expect(canComputeBullseye(issues, m)).toBe(false)
  })

  it('allows compute for prototype fixture', () => {
    const m = prototypeBullseyeMeasurements()
    const issues = buildBullseyeIssues(m, false)
    expect(canComputeBullseye(issues, m)).toBe(true)
  })
})
