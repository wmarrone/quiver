import { describe, expect, it } from 'vitest'
import {
  cohortRecomputePayloadSchema,
  isScheduledWorkKind,
  scheduledWorkWeight,
} from '../scheduledWorkPayload'

describe('cohort recompute work kind', () => {
  it('is light and registered', () => {
    expect(isScheduledWorkKind('rpt.patient_cohorts_recompute')).toBe(true)
    expect(scheduledWorkWeight('rpt.patient_cohorts_recompute')).toBe('light')
    expect(scheduledWorkWeight('vcp.precompute')).toBe('heavy')
    expect(scheduledWorkWeight('not-a-kind')).toBeNull()
  })

  it('rejects a payload that omits the run slug', () => {
    expect(cohortRecomputePayloadSchema.safeParse({ lockHolder: 'h' }).success).toBe(false)
  })
})
