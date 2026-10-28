import { describe, expect, it } from 'vitest'
import { backgroundWorkKindLabel } from './kindLabel'

describe('backgroundWorkKindLabel', () => {
  it('names a patient cohort recompute instead of leaving it as visit dates', () => {
    expect(backgroundWorkKindLabel('rpt.patient_cohorts_recompute')).toBe(
      'Patient cohort recompute',
    )
    expect(backgroundWorkKindLabel('vcp.precompute')).toBe('Planner snapshot')
    expect(backgroundWorkKindLabel('vcp.recompute_visit_dates')).toBe('Visit dates')
  })
})
