/**
 * Deployed cohort computation version until a definition-version column exists.
 * The request body cannot change it.
 */
export const PATIENT_COHORT_COMPUTATION_VERSION = 1

export function patientCohortComputationVersion(): number {
  return PATIENT_COHORT_COMPUTATION_VERSION
}
