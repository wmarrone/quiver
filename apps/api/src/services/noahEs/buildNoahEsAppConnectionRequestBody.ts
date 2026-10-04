import {
  NOAH_ES_CONTROL_PATIENT_MANAGEMENT,
  NOAH_ES_DATA_TYPES,
  NOAH_ES_PATIENT_FIELDS,
  NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL,
  noahEsRequestedGrantOrder,
} from '@quiver/types'

/**
 * Outbound AppConnectionRequest body.
 * The catalog is the full HIMSA patient-field list, the QA data-type list except 127 and 128,
 * and Advanced. Patient management is DoNotRequest. JSON names match the HIMSA Postman wire example (camelCase).
 */
export type NoahEsAppConnectionRequestBody = {
  patientFields: readonly string[]
  dataTypes: readonly number[]
  userAccountAccessLevel: typeof NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL
  controlPatientManagement: typeof NOAH_ES_CONTROL_PATIENT_MANAGEMENT
}

export function buildNoahEsAppConnectionRequestBody(): NoahEsAppConnectionRequestBody {
  return {
    patientFields: NOAH_ES_PATIENT_FIELDS,
    dataTypes: NOAH_ES_DATA_TYPES,
    userAccountAccessLevel: NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL,
    controlPatientManagement: NOAH_ES_CONTROL_PATIENT_MANAGEMENT,
  }
}

/** Names this catalog asked for. Unrequested HIMSA rows must not change operator status. */
export function noahEsRequestedGrantNames(): ReadonlySet<string> {
  return new Set(noahEsRequestedGrantOrder())
}
