/**
 * Outbound AppConnectionRequest body. No scope argument — callers cannot widen this increment.
 * DataTypes are the codes `routeSunoNoahDataType` routes to measure or device.
 */
export type NoahEsAppConnectionRequestBody = {
  PatientFields: readonly ['FirstName', 'LastName', 'BirthDate']
  DataTypes: readonly number[]
  UserAccountAccessLevel: 'Basic'
  ControlPatientManagement: 'DoNotRequest'
}

const PATIENT_FIELDS = ['FirstName', 'LastName', 'BirthDate'] as const
const DATA_TYPES = [1, 3, 4, 16, 125, 126, 137, 129, 130, 131, 132, 133] as const

export function buildNoahEsAppConnectionRequestBody(): NoahEsAppConnectionRequestBody {
  return {
    PatientFields: PATIENT_FIELDS,
    DataTypes: DATA_TYPES,
    UserAccountAccessLevel: 'Basic',
    ControlPatientManagement: 'DoNotRequest',
  }
}
