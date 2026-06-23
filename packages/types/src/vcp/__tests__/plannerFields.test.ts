import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import {
  isVcpPlannerUserEditableActualField,
  listMissingVcpEquilibriumActualFields,
  VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS,
} from '../plannerFields.js'

describe('isVcpPlannerUserEditableActualField', () => {
  it('returns false when no planner actual fields are manually editable', () => {
    expect(VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS).toHaveLength(0)
    expect(isVcpPlannerUserEditableActualField('availableNewPatientCount')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('repurchaseRate')).toBe(false)
  })

  it('returns false for org-hydrated fields', () => {
    expect(isVcpPlannerUserEditableActualField('closeRate')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('hoursAvailable')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('averageTransactionPrice')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('minutesSpentExisting')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('minutesSpentNewHelped')).toBe(false)
    expect(isVcpPlannerUserEditableActualField('minutesSpentNewNotHelped')).toBe(false)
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
