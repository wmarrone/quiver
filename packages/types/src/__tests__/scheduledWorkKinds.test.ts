import { describe, expect, it } from 'vitest'
import { SCHEDULED_WORK_KINDS } from '../scheduledWork'

describe('SCHEDULED_WORK_KINDS', () => {
  it('includes the patient cohort recompute kind', () => {
    expect(SCHEDULED_WORK_KINDS).toContain('rpt.patient_cohorts_recompute')
  })
})
