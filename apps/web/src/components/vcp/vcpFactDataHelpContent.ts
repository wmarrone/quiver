import type { VcpFactField, VcpPlannerActualsResponse } from '@quiver/types'
import { VCP_FACT_DEFINITIONS } from '@quiver/types'

export type VcpFactDataHelpRow = {
  field: VcpFactField
  label: string
  cohort: string
  count: string
}

const NEW_PATIENT_COHORT =
  'Patients in a given month who had a hearing test and for whom that month contains their first-ever hearing test at the practice (full history, not limited to the planner window). Hearing tests are detected via AUDG measures on completed visits or visits mapped to Testing / Test and Fit appointment types.'
const REPURCHASE_COHORT =
  'Patients in a given month who had a hearing test, have had at least one prior hearing test at the practice, and whose most recent prior HAID purchase was four or more years before that month’s test.'

function factDefinition(field: VcpFactField) {
  return VCP_FACT_DEFINITIONS.find((d) => d.field === field)
}

function buildNewPatientCountHelp(actuals: VcpPlannerActualsResponse | null): string {
  const base = factDefinition('newPatientCount')?.description ?? 'New patient count.'
  if (actuals == null) {
    return `${base} ${NEW_PATIENT_COHORT}`
  }
  return `${base} ${NEW_PATIENT_COHORT} Sum for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}).`
}

function buildRepurchaseOppCountHelp(actuals: VcpPlannerActualsResponse | null): string {
  const base = factDefinition('repurchaseOppCount')?.description ?? 'Repurchase opportunity count.'
  if (actuals == null) {
    return `${base} ${REPURCHASE_COHORT}`
  }
  return `${base} ${REPURCHASE_COHORT} Sum for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}).`
}

function buildCountHelp(field: VcpFactField, actuals: VcpPlannerActualsResponse | null): string {
  if (field === 'newPatientCount') {
    return buildNewPatientCountHelp(actuals)
  }
  return buildRepurchaseOppCountHelp(actuals)
}

export function buildVcpFactDataHelpRows(
  actuals: VcpPlannerActualsResponse | null,
): VcpFactDataHelpRow[] {
  return VCP_FACT_DEFINITIONS.map((definition) => ({
    field: definition.field,
    label: definition.label,
    cohort: definition.field === 'newPatientCount' ? NEW_PATIENT_COHORT : REPURCHASE_COHORT,
    count: buildCountHelp(definition.field, actuals),
  }))
}
