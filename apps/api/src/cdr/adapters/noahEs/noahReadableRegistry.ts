import type {
  NoahClinicalReviewPatient,
  NoahEsDataType,
  NoahEsPatientField,
  NoahReadableFamilyId,
} from '@quiver/types'

/**
 * The executable §3.1 use inventory. Every requested data type and patient
 * field has exactly one decision. Both maps are keyed by the catalog types, so
 * a code or field added to the request without a decision does not compile.
 */

/** The open item that keeps a code off every clinician view. */
export type NoahReadableOpenQuestion =
  /** Flo: a public name or root name. */
  | 'Q-F1'
  /** Flo: element names and label wording for the family. */
  | 'Q-F5'
  /** Thomas: the names-only census of where public bodies sit. */
  | 'census'

export type NoahReadableTrimCandidate = 'T1' | 'T2' | 'T3' | 'T4'

export type NoahDataTypeDecision =
  | { kind: 'existing_surface'; surface: 'audiogram' | 'real_ear' }
  /**
   * Shown through a family descriptor in `noahReadableFamilies.ts`. A partial
   * family shows some registered elements and counts the rest until `pending`
   * names them. Whether partial counts as §3.1 use is Flo's call, not this map's.
   */
  | { kind: 'family'; family: NoahReadableFamilyId; coverage: 'full' }
  | {
      kind: 'family'
      family: NoahReadableFamilyId
      coverage: 'partial'
      pending: NoahReadableOpenQuestion
    }
  | {
      kind: 'not_displayed'
      pending: NoahReadableOpenQuestion
      trim?: Exclude<NoahReadableTrimCandidate, 'T1'>
    }

export type NoahPatientValueKind =
  | 'text'
  /** Unconstrained text. Larger cap, shortened notice, never logged or audited by value. */
  | 'free_text'
  | 'date'
  | 'datetime'
  | 'boolean'
  | 'gender'

export type NoahPatientRowColumn = keyof Pick<
  NoahClinicalReviewPatient,
  | 'givenName'
  | 'familyName'
  | 'middleName'
  | 'dateOfBirth'
  | 'email'
  | 'addressLine1'
  | 'addressLine2'
  | 'city'
  | 'state'
  | 'country'
  | 'postalCode'
>

export type NoahPatientFieldDecision =
  | {
      kind: 'shown'
      source: 'row'
      label: string
      column: NoahPatientRowColumn
      valueKind: 'text' | 'date'
    }
  | { kind: 'shown'; source: 'chart'; label: string; valueKind: NoahPatientValueKind }
  /** Requested, but the public Patient object does not carry it. */
  | { kind: 'not_received'; label: string }
  /** Never read and never in the response. */
  | { kind: 'trim_candidate'; trim: 'T1' }
  /** National identifier and photo. Never read, shown, labeled or counted. Mark's Q5. */
  | { kind: 'excluded_q5' }

const notDisplayed = (
  pending: NoahReadableOpenQuestion,
  trim?: Exclude<NoahReadableTrimCandidate, 'T1'>,
): NoahDataTypeDecision => ({
  kind: 'not_displayed',
  pending,
  ...(trim != null ? { trim } : {}),
})

// TODO(Q-F5): each code below gets a family once Flo names its elements. Do not guess HIMSA names.
const pendingNames = notDisplayed('Q-F5')

const partialFamily = (
  family: NoahReadableFamilyId,
  pending: NoahReadableOpenQuestion,
): NoahDataTypeDecision => ({ kind: 'family', family, coverage: 'partial', pending })

// TODO(Q-F5): tympanogram measured values are counted, not shown, until Flo names them.
const admittance = partialFamily('admittance', 'Q-F5')
// TODO(Q-F5): selection elements beyond instrument type and serial number wait on Flo's names.
const selection = partialFamily('hearing_instrument_selection', 'Q-F5')
// TODO(Q-F5): fitting gains and targets are counted, not shown, until Flo names them.
const fitting = partialFamily('hearing_instrument_fitting', 'Q-F5')

export const NOAH_DATA_TYPE_DECISIONS: Readonly<Record<NoahEsDataType, NoahDataTypeDecision>> = {
  1: { kind: 'existing_surface', surface: 'audiogram' },
  3: { kind: 'existing_surface', surface: 'real_ear' },
  4: { kind: 'existing_surface', surface: 'real_ear' },
  5: pendingNames,
  6: pendingNames,
  7: pendingNames,
  8: pendingNames,
  9: pendingNames,
  10: pendingNames,
  11: pendingNames,
  12: pendingNames,
  13: pendingNames,
  14: pendingNames,
  15: admittance,
  16: admittance,
  17: pendingNames,
  18: pendingNames,
  19: pendingNames,
  20: pendingNames,
  21: pendingNames,
  22: pendingNames,
  23: pendingNames,
  24: pendingNames,
  25: pendingNames,
  26: pendingNames,
  27: pendingNames,
  28: pendingNames,
  29: pendingNames,
  30: pendingNames,
  125: pendingNames,
  126: pendingNames,
  129: selection,
  130: selection,
  131: fitting,
  132: fitting,
  133: pendingNames,
  135: pendingNames,
  136: notDisplayed('census'),
  137: notDisplayed('census', 'T2'),
  256: pendingNames,
  257: pendingNames,
  258: pendingNames,
  // TODO(Q-F1): the questionnaire information root is not named yet.
  259: notDisplayed('Q-F1'),
  260: pendingNames,
  261: pendingNames,
  262: pendingNames,
  263: pendingNames,
  264: pendingNames,
  265: pendingNames,
  266: pendingNames,
  267: pendingNames,
  268: pendingNames,
  269: pendingNames,
  270: pendingNames,
  271: pendingNames,
  // TODO(Q-F1): no public name found for 300 to 302.
  300: notDisplayed('Q-F1', 'T3'),
  301: notDisplayed('Q-F1', 'T3'),
  302: notDisplayed('Q-F1', 'T3'),
  303: notDisplayed('census'),
}

const row = (
  label: string,
  column: NoahPatientRowColumn,
  valueKind: 'text' | 'date' = 'text',
): NoahPatientFieldDecision => ({ kind: 'shown', source: 'row', label, column, valueKind })

const chart = (
  label: string,
  valueKind: NoahPatientValueKind = 'text',
): NoahPatientFieldDecision => ({ kind: 'shown', source: 'chart', label, valueKind })

export const NOAH_PATIENT_FIELD_DECISIONS: Readonly<
  Record<NoahEsPatientField, NoahPatientFieldDecision>
> = {
  PatientNo: chart('Patient number'),
  FirstName: row('First name', 'givenName'),
  LastName: row('Last name', 'familyName'),
  MiddleName: row('Middle name', 'middleName'),
  Gender: chart('Gender', 'gender'),
  BirthDate: row('Date of birth', 'dateOfBirth', 'date'),
  Salutation: chart('Salutation'),
  Title: chart('Title'),
  Address1: row('Address line 1', 'addressLine1'),
  Address2: row('Address line 2', 'addressLine2'),
  Address3: chart('Address line 3'),
  Province: row('State or province', 'state'),
  Zip: row('Postal code', 'postalCode'),
  City: row('City', 'city'),
  Country: row('Country', 'country'),
  HomePhone: chart('Home phone'),
  WorkPhone: chart('Work phone'),
  Ssnumber: { kind: 'excluded_q5' },
  EmailAddress: row('Email', 'email'),
  Insurance1: chart('Insurance 1', 'free_text'),
  Insurance2: chart('Insurance 2', 'free_text'),
  Referral: chart('Referral'),
  Physician: chart('Physician'),
  MobilePhone: chart('Mobile phone'),
  Other1: chart('Other 1', 'free_text'),
  Other2: chart('Other 2', 'free_text'),
  Active: chart('Active in Noah', 'boolean'),
  Comment: chart('Comment', 'free_text'),
  Photo: { kind: 'excluded_q5' },
  PatientCategories: { kind: 'not_received', label: 'Patient categories' },
  PatientDate: chart('Patient date', 'datetime'),
  CreatorUserAccountId: { kind: 'trim_candidate', trim: 'T1' },
  Updated: chart('Updated in Noah', 'datetime'),
}

/** Stored chart keys for a field: camelCase as the public schema returns, then PascalCase. */
export function noahPatientStoredKeys(field: NoahEsPatientField): readonly [string, string] {
  return [field.charAt(0).toLowerCase() + field.slice(1), field]
}
