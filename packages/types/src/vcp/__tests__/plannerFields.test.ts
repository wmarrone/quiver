import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import {
  isVcpPlannerUserEditableActualField,
  listMissingVcpEquilibriumActualFields,
  VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS,
} from '../plannerFields.js'

describe('isVcpPlannerUserEditableActualField', () => {
  it('returns true for the six manual planner actual fields', () => {
    for (const field of VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS) {
      expect(isVcpPlannerUserEditableActualField(field)).toBe(true)
    }
  })

  it('returns false for org-hydrated fields', () => {
    expect(isVcpPlannerUserEditableActualField('hoursAvailable')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('averageTransactionPrice')).toBe(false)
  })
})

describe('listMissingVcpEquilibriumActualFields', () => {
  it('lists all required fields when metrics are empty', () => {
    const missing = listMissingVcpEquilibriumActualFields(emptyVcpCalculatorMetrics())
    expect(missing).toHaveLength(9)
  })

  it('returns empty when all equilibrium actuals are set', () => {
    const metrics = emptyVcpCalculatorMetrics()
    metrics.availableNewPatientCount.actual = 1
    metrics.hoursAvailable.actual = 1
    metrics.minutesSpentNewHelped.actual = 1
    metrics.minutesSpentNewNotHelped.actual = 1
    metrics.minutesSpentExisting.actual = 1
    metrics.closeRate.actual = 1
    metrics.activeDatabaseDeclineRate.actual = 1
    metrics.averageTransactionPrice.actual = 1
    metrics.repurchaseRate.actual = 1

    expect(listMissingVcpEquilibriumActualFields(metrics)).toEqual([])
  })
})
