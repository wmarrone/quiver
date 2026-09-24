/**
 * Outbound AppConnectionRequest body. No scope argument — callers cannot widen this increment.
 * DataTypes are the codes `routeSunoNoahDataType` routes to measure or device.
 * JSON names match the HIMSA Postman wire example (camelCase).
 */
export type NoahEsAppConnectionRequestBody = {
  patientFields: readonly ['FirstName', 'LastName', 'BirthDate']
  dataTypes: readonly number[]
  userAccountAccessLevel: 'Basic'
  controlPatientManagement: 'DoNotRequest'
}

const PATIENT_FIELDS = ['FirstName', 'LastName', 'BirthDate'] as const
const DATA_TYPES = [1, 3, 4, 16, 125, 126, 137, 129, 130, 131, 132, 133] as const

export function buildNoahEsAppConnectionRequestBody(): NoahEsAppConnectionRequestBody {
  return {
    patientFields: PATIENT_FIELDS,
    dataTypes: DATA_TYPES,
    userAccountAccessLevel: 'Basic',
    controlPatientManagement: 'DoNotRequest',
  }
}

/** Names this increment asked for. Unrequested HIMSA rows must not change operator status. */
export function noahEsRequestedGrantNames(): ReadonlySet<string> {
  const body = buildNoahEsAppConnectionRequestBody()
  return new Set<string>([
    ...body.patientFields,
    ...body.dataTypes.map(String),
    body.userAccountAccessLevel,
  ])
}
