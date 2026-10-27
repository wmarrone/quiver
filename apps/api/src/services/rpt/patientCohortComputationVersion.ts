import { DEFINITION_VERSION } from '@quiver/definitions'

/** The deployed definition version. The request body cannot change it. */
export const PATIENT_COHORT_COMPUTATION_VERSION = DEFINITION_VERSION

export function patientCohortComputationVersion(): number {
  return DEFINITION_VERSION
}
