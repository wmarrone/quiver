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

/**
 * The one owner of data-type names. Official HIMSA constant names, from Flo's
 * names-only list and the public HIMSA Constant Definitions table, in sentence
 * case. A code with no confirmed public name stays numeric.
 * HIMSA spells 259 "Questionaire"; the clinician label does not.
 */
export const NOAH_ES_DATA_TYPE_LABELS: Readonly<Record<number, string>> = {
  1: 'Audiogram',
  3: 'Real ear measurements, left ear',
  4: 'Real ear measurements, right ear',
  5: 'Hearing instrument tests, left',
  6: 'Hearing instrument tests, right',
  7: 'Electric response audiometry, left',
  8: 'Electric response audiometry, right',
  9: 'Spontaneous otoacoustic emissions, left',
  10: 'Spontaneous otoacoustic emissions, right',
  11: 'Transient evoked otoacoustic emissions, left',
  12: 'Transient evoked otoacoustic emissions, right',
  13: 'Distortion product otoacoustic emissions, left',
  14: 'Distortion product otoacoustic emissions, right',
  15: 'Admittance, left ear',
  16: 'Admittance, right ear',
  17: 'Loudness scaling, left',
  18: 'Loudness scaling, right',
  19: 'Most comfortable range, left',
  20: 'Most comfortable range, right',
  21: 'NYS, left',
  22: 'NYS, right',
  23: 'Video otoscopy, left',
  24: 'Video otoscopy, right',
  25: 'Distortion product input-output curve, left',
  26: 'Distortion product input-output curve, right',
  27: 'OAE probe fitting, left',
  28: 'OAE probe fitting, right',
  29: 'OAE screening, left',
  30: 'OAE screening, right',
  125: 'Other measurements, left',
  126: 'Other measurements, right',
  129: 'Hearing instrument selection, left ear',
  130: 'Hearing instrument selection, right ear',
  131: 'Hearing instrument fitting, left ear',
  132: 'Hearing instrument fitting, right ear',
  133: 'Remote control selection',
  135: 'Other hearing instrument information, both ears',
  136: 'Other fitting, left',
  137: 'Other fitting, right ear',
  256: 'Journal entry',
  257: 'Other information',
  258: 'Order form',
  259: 'Questionnaire information',
  260: 'File attachment',
  261: 'Earscan, left',
  262: 'Earscan, right',
  263: 'Scan meta data',
  264: 'Cochlear sound processor selection, left',
  265: 'Cochlear sound processor selection, right',
  266: 'Cochlear sound processor programming, left',
  267: 'Cochlear sound processor programming, right',
  268: 'Report comments',
  269: 'Audiogram meta data',
  270: 'Tinnitus',
  271: 'Equipment information',
  303: 'Dashboard notification',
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
