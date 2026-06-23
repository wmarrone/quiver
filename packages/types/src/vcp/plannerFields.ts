import type { VcpPlannerActualsResponse } from '../api/vcpPlanner.js'
import type { VcpCalculatorMetrics, VcpMetricField } from './metrics.js'

/** Planner Actual inputs the user may type; not overwritten by org hydration. */
export const VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS =
  [] as const satisfies readonly VcpMetricField[]

export type VcpPlannerUserEditableActualField =
  (typeof VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS)[number]

const EDITABLE_ACTUAL_FIELD_SET = new Set<VcpMetricField>(VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS)

/** Actual fields required to evaluate the equilibrium model. */
export const VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS = [
  'availableNewPatientCount',
  'hoursAvailable',
  'minutesSpentNewHelped',
  'minutesSpentNewNotHelped',
  'minutesSpentExisting',
  'closeRate',
  'activeDatabaseDeclineRate',
  'averageTransactionPrice',
  'repurchaseRate',
] as const satisfies readonly VcpMetricField[]

const EQUILIBRIUM_REQUIRED_ACTUAL_FIELD_SET = new Set<VcpMetricField>(
  VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS,
)

export function getVcpPlannerHydratedActual(
  field: VcpMetricField,
  actuals: VcpPlannerActualsResponse,
): number | null {
  switch (field) {
    case 'availableNewPatientCount':
      return actuals.facts.newPatientCount
    case 'hoursAvailable':
      return actuals.hoursAvailableActual
    case 'minutesSpentNewHelped':
      return actuals.minutesSpentNewHelpedActual
    case 'minutesSpentNewNotHelped':
      return actuals.minutesSpentNewNotHelpedActual
    case 'minutesSpentExisting':
      return actuals.minutesSpentExistingActual
    case 'closeRate':
      return actuals.closeRateActual
    case 'activeDatabaseDeclineRate':
      return actuals.activeDatabaseDeclineRateActual
    case 'averageTransactionPrice':
      return actuals.averageTransactionPriceActual
    case 'repurchaseRate':
      return actuals.repurchaseRateActual
    default:
      return null
  }
}

export function isVcpPlannerUserEditableActualField(
  field: VcpMetricField,
  actuals?: VcpPlannerActualsResponse | null,
): boolean {
  if (EDITABLE_ACTUAL_FIELD_SET.has(field)) {
    return true
  }
  if (actuals == null || actuals.practiceOrgCount === 0) {
    return false
  }
  if (!EQUILIBRIUM_REQUIRED_ACTUAL_FIELD_SET.has(field)) {
    return false
  }
  return getVcpPlannerHydratedActual(field, actuals) == null
}

export function listMissingVcpEquilibriumActualFields(
  metrics: VcpCalculatorMetrics,
): VcpMetricField[] {
  const missing: VcpMetricField[] = []
  for (const field of VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS) {
    if (metrics[field].actual === null) {
      missing.push(field)
    }
  }
  return missing
}
