import { describe, expect, it } from 'vitest'
import { VCP_FACT_FIELDS, emptyVcpPlannerFacts } from '../facts.js'

describe('vcp planner facts', () => {
  it('names the two cohort fields and starts them empty', () => {
    expect(VCP_FACT_FIELDS).toEqual(['newPatientCount', 'repurchaseOppCount'])
    expect(emptyVcpPlannerFacts()).toEqual({
      newPatientCount: null,
      newPatientCohortMonthlySeries: null,
      repurchaseOppCount: null,
      repurchaseCohortMonthlySeries: null,
    })
  })
})
