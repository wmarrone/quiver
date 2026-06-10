import { describe, expect, it } from 'vitest'
import { VCP_FACT_DEFINITIONS, VCP_FACT_FIELDS, emptyVcpPlannerFacts } from '../facts.js'

describe('VCP fact registry', () => {
  it('defines new patient and repurchase facts', () => {
    expect(VCP_FACT_FIELDS).toEqual(['newPatientCount', 'repurchaseOppCount'])
    expect(VCP_FACT_DEFINITIONS).toHaveLength(2)
  })

  it('returns empty planner facts', () => {
    expect(emptyVcpPlannerFacts()).toEqual({
      newPatientCount: null,
      newPatientCohortMonthlySeries: null,
      repurchaseOppCount: null,
      repurchaseCohortMonthlySeries: null,
    })
  })
})
