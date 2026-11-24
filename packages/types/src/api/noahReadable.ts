import type { NOAH_ES_DATA_TYPES, NOAH_ES_PATIENT_FIELDS } from '../noahEsGrantCatalog.js'
import type { NoahRecordTreeUnit } from './noahClinicalReview.js'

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

/** Family views. Each id lands with its descriptor; later families wait on Flo's names. */
export const NOAH_READABLE_FAMILY_IDS = [
  'admittance',
  'hearing_instrument_selection',
  'hearing_instrument_fitting',
] as const

export type NoahReadableFamilyId = (typeof NOAH_READABLE_FAMILY_IDS)[number]

export const NOAH_READABLE_SURFACES = ['audiogram', 'real_ear'] as const

export type NoahReadableSurface = (typeof NOAH_READABLE_SURFACES)[number]

export const NOAH_READABLE_NOT_DISPLAYED_REASONS = [
  'no_view_for_record',
  'encrypted_only',
  'parse_rejected',
  'unparsed',
  'empty',
] as const

export type NoahReadableNotDisplayedReason = (typeof NOAH_READABLE_NOT_DISPLAYED_REASONS)[number]

/** A table shows at most this many rows, then says how many it held. */
export const NOAH_READABLE_TABLE_MAX_ROWS = 50

/** A cell longer than this is shortened, and the cell says so. */
export const NOAH_READABLE_CELL_MAX_CHARS = 256

export type NoahReadableCell =
  | { kind: 'text'; text: string; shortened?: true }
  /** A level, with its unit exactly as the record tree shows it. No conversion. */
  | { kind: 'level'; text: string; unit: NoahRecordTreeUnit }
  | { kind: 'empty' }

export type NoahReadableSection =
  | { kind: 'fields'; title: string; rows: { label: string; cell: NoahReadableCell }[] }
  | {
      kind: 'table'
      title: string
      columns: { id: string; label: string }[]
      rows: NoahReadableCell[][]
      truncated?: { shown: number; total: number }
    }
  /** The record is already shown on another surface of the clinical chart. */
  | { kind: 'pointer'; surface: NoahReadableSurface }
  /** Fixed sentence chosen by the web. The server never sends notice text. */
  | { kind: 'notice'; notice: 'encrypted_part' }

export type NoahReadableOutcome =
  | {
      kind: 'view'
      family: NoahReadableFamilyId | 'existing_surface'
      title: string
      sections: NoahReadableSection[]
      notShown: { unregistered: number; unparsed: number }
    }
  | { kind: 'not_displayed'; reason: NoahReadableNotDisplayedReason }

export type NoahActionReadableResponse = {
  captureSlug: string
  outcome: NoahReadableOutcome
}
