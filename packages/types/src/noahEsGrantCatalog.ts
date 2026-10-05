/**
 * AppConnection catalog posted for every practice.
 * Patient fields are the HIMSA PatientField enum except Unknown.
 * Data types are the public QA catalog on 2026-09-29, except 127 and 128.
 * HIMSA QA rejects those two as invalid on AppConnection.
 * Spellings match Swagger, including Ssnumber.
 */
export const NOAH_ES_PATIENT_FIELDS = [
  'PatientNo',
  'FirstName',
  'LastName',
  'MiddleName',
  'Gender',
  'BirthDate',
  'Salutation',
  'Title',
  'Address1',
  'Address2',
  'Address3',
  'Province',
  'Zip',
  'City',
  'Country',
  'HomePhone',
  'WorkPhone',
  'Ssnumber',
  'EmailAddress',
  'Insurance1',
  'Insurance2',
  'Referral',
  'Physician',
  'MobilePhone',
  'Other1',
  'Other2',
  'Active',
  'Comment',
  'Photo',
  'PatientCategories',
  'PatientDate',
  'CreatorUserAccountId',
  'Updated',
] as const

export const NOAH_ES_DATA_TYPES = [
  1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27,
  28, 29, 30, 125, 126, 129, 130, 131, 132, 133, 135, 136, 137, 256, 257, 258, 259, 260, 261, 262,
  263, 264, 265, 266, 267, 268, 269, 270, 271, 300, 301, 302, 303,
] as const

/** Names for the codes Clinical Data Review already knows. Other codes stay numeric. */
export const NOAH_ES_DATA_TYPE_LABELS: Readonly<Record<number, string>> = {
  1: 'Audiogram',
  3: 'Real ear',
  16: 'Impedance',
  125: 'Speech',
  126: 'Questionnaire',
  129: 'Hearing instrument selection',
  131: 'Hearing instrument fitting',
  256: 'Journal',
}

/** Description wins. A known code is next. Anything else is `Data type N`. */
export function noahEsDataTypeLabel(dataType: number | null, description: string | null): string {
  const named = description?.trim() ?? ''
  if (named.length > 0) return named
  if (dataType != null && NOAH_ES_DATA_TYPE_LABELS[dataType] != null) {
    return NOAH_ES_DATA_TYPE_LABELS[dataType]
  }
  if (dataType != null) return `Data type ${dataType}`
  return 'Action'
}

export const NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL = 'Advanced' as const

/**
 * Value sent on AppConnectionRequest for this certification.
 * ADR-0017 still names `RequestWithNonExclusivePatientManagement` for a later writer.
 * This submission does not request it.
 */
export const NOAH_ES_CONTROL_PATIENT_MANAGEMENT = 'DoNotRequest' as const

/** Row name for the scalar controlPatientManagement permission on the operator page. */
export const NOAH_ES_PATIENT_MANAGEMENT_GRANT = 'controlPatientManagement' as const

/** Request order: patient fields, data types, and user account. Patient management is not requested. */
export function noahEsRequestedGrantOrder(): readonly string[] {
  return [
    ...NOAH_ES_PATIENT_FIELDS,
    ...NOAH_ES_DATA_TYPES.map(String),
    NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL,
  ]
}
