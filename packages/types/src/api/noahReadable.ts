import type { NOAH_ES_DATA_TYPES, NOAH_ES_PATIENT_FIELDS } from '../noahEsGrantCatalog.js'

export type NoahEsPatientField = (typeof NOAH_ES_PATIENT_FIELDS)[number]

export type NoahEsDataType = (typeof NOAH_ES_DATA_TYPES)[number]

/**
 * Requested fields that never appear on the patient record: the identity
 * fields (Mark's Q5) and the creator account id (trim candidate T1).
 */
export const NOAH_PATIENT_RECORD_EXCLUDED_FIELDS = [
  'Ssnumber',
  'Photo',
  'CreatorUserAccountId',
] as const satisfies readonly NoahEsPatientField[]

/** A plain text field longer than this is not displayed. */
export const NOAH_PATIENT_RECORD_TEXT_MAX_CHARS = 256

/** Free text (comment, other, insurance) is shortened to this many characters. */
export const NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS = 2000

export const NOAH_PATIENT_GENDER_LABELS = ['Male', 'Female', 'Unknown'] as const

export type NoahPatientRecordNotDisplayedReason =
  | 'unsupported_shape'
  | 'too_long'
  | 'chart_not_kept'
  | 'not_received'

export type NoahPatientRecordValue =
  | { kind: 'text'; text: string; shortened?: true }
  | { kind: 'date'; date: string }
  | { kind: 'datetime'; at: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'enum'; text: (typeof NOAH_PATIENT_GENDER_LABELS)[number] }
  | { kind: 'not_recorded' }
  | { kind: 'not_displayed'; reason: NoahPatientRecordNotDisplayedReason }

export type NoahPatientRecordField = {
  field: Exclude<NoahEsPatientField, (typeof NOAH_PATIENT_RECORD_EXCLUDED_FIELDS)[number]>
  label: string
  value: NoahPatientRecordValue
}
