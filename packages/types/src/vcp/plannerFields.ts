import type { VcpCalculatorMetrics, VcpMetricField } from './metrics.js'

/** Planner Actual inputs the user may type; not overwritten by org hydration. */
export const VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS = [
  'availableNewPatientCount',
  'closeRate',
  'repurchaseRate',
  'minutesSpentExisting',
  'minutesSpentNewHelped',
  'minutesSpentNewNotHelped',
] as const satisfies readonly VcpMetricField[]

export type VcpPlannerUserEditableActualField =
  (typeof VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS)[number]

const EDITABLE_ACTUAL_FIELD_SET = new Set<VcpMetricField>(VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS)

export function isVcpPlannerUserEditableActualField(field: VcpMetricField): boolean {
  return EDITABLE_ACTUAL_FIELD_SET.has(field)
}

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
