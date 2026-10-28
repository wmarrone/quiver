import type { OperatorBackgroundWorkItem } from '@quiver/types'

export function backgroundWorkKindLabel(kind: OperatorBackgroundWorkItem['kind']): string {
  if (kind === 'vcp.precompute') return 'Planner snapshot'
  if (kind === 'rpt.patient_cohorts_recompute') return 'Patient cohort recompute'
  return 'Visit dates'
}
