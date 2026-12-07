import { parseAnswerPath, type AnswerPath } from '../schemas/questionnaires/answerPath.js'

export const INTAKE_SECTIONS = [1, 2, 3, 4] as const
export type IntakeSectionNumber = (typeof INTAKE_SECTIONS)[number]

/**
 * Waterloo Form 3063 mapping provenance for a canonical intake concept.
 * Only a real Waterloo 3063 field ID (or many-to-one split field IDs) or a
 * confirmed `'no_source'` from Mark/Megan's writeup is permitted — never a
 * synthetic placeholder string (FLO45P-6, Bob L2).
 */
export type IntakeWaterloo3063Source =
  | { readonly kind: 'suno_3063'; readonly fieldId: string }
  | { readonly kind: 'suno_3063_many_to_one'; readonly fieldIds: readonly [string, ...string[]] }
  | { readonly kind: 'no_source' }

export type IntakeConceptDefinition = {
  /** Exact `AnswerPath` (`qid`, `qid.sub`, or `qid.row.col`) — lowercase `snake_case`, no section prefix. */
  readonly key: AnswerPath
  readonly section: IntakeSectionNumber
  readonly label: string
  readonly careReportCritical: boolean
  readonly redFlag: boolean
  readonly clinicallyRequired: boolean
  readonly manyToOneFromSuno: boolean
  /**
   * `null` strictly while awaiting MQ2 (Megan's sheet and the Waterloo 3063
   * mapping writeup) under content gate FLO45P-6. Never defaults to `'no_source'`.
   */
  readonly waterloo3063Source: IntakeWaterloo3063Source | null
}

function concept(
  rawKey: string,
  spec: Omit<IntakeConceptDefinition, 'key'>,
): IntakeConceptDefinition {
  return Object.freeze({
    key: parseAnswerPath(rawKey),
    ...spec,
  })
}

const MEDICAL_CONDITIONS = [
  { id: 'high_blood_pressure', label: 'High blood pressure' },
  { id: 'heart_disease', label: 'Heart disease' },
  { id: 'diabetes', label: 'Diabetes' },
  { id: 'stroke_tia', label: 'Stroke / TIA' },
  { id: 'parkinsons', label: "Parkinson's disease" },
  { id: 'autoimmune_thyroid', label: 'Autoimmune / thyroid condition' },
  { id: 'cancer_treatment', label: 'Cancer / cancer treatment' },
  { id: 'alzheimers_dementia', label: "Alzheimer's / dementia" },
  { id: 'other', label: 'Other medical condition' },
] as const

const SECTION_I_CONCEPTS: readonly IntakeConceptDefinition[] = [
  concept('full_name', {
    section: 1,
    label: 'Full name',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: true,
    manyToOneFromSuno: true,
    waterloo3063Source: null,
  }),
  concept('preferred_name', {
    section: 1,
    label: 'Preferred name',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('preferred_language', {
    section: 1,
    label: 'Preferred language',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('dob', {
    section: 1,
    label: 'Date of birth',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('gender', {
    section: 1,
    label: 'Gender',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('address', {
    section: 1,
    label: 'Address',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: true,
    waterloo3063Source: null,
  }),
  concept('phone.number', {
    section: 1,
    label: 'Primary phone',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('phone.type', {
    section: 1,
    label: 'Phone type',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('email', {
    section: 1,
    label: 'Email',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('emergency_contact.name', {
    section: 1,
    label: 'Emergency contact name',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('emergency_contact.relationship', {
    section: 1,
    label: 'Emergency contact relationship',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('emergency_contact.phone', {
    section: 1,
    label: 'Emergency contact phone',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('pcp', {
    section: 1,
    label: 'Primary care provider',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('insurance.carrier', {
    section: 1,
    label: 'Insurance carrier',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('insurance.member_id', {
    section: 1,
    label: 'Insurance member ID',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('insurance.group_number', {
    section: 1,
    label: 'Insurance group number',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('referral_source', {
    section: 1,
    label: 'How did you hear about us',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('appointment_reminder_preference', {
    section: 1,
    label: 'Appointment reminder preference',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('reason_for_visit', {
    section: 1,
    label: 'Reason for visit',
    careReportCritical: false,
    redFlag: false,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
]

const SECTION_II_CONCEPTS: readonly IntakeConceptDefinition[] = [
  concept('hearing_difficulty_laterality', {
    section: 2,
    label: 'Hearing difficulty laterality',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('hearing_asymmetry', {
    section: 2,
    label: 'Asymmetric hearing loss',
    careReportCritical: true,
    redFlag: true,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('hearing_onset_date', {
    section: 2,
    label: 'Hearing loss onset date or event',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('hearing_onset_pattern', {
    section: 2,
    label: 'Hearing loss onset pattern',
    careReportCritical: true,
    redFlag: true,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('prior_hearing_test', {
    section: 2,
    label: 'Prior hearing test',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('prior_hearing_test_details', {
    section: 2,
    label: 'Prior hearing test details',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('hearing_aid_history', {
    section: 2,
    label: 'Hearing aid history',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('loud_noise_exposure', {
    section: 2,
    label: 'Loud noise exposure',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('loud_noise_details', {
    section: 2,
    label: 'Loud noise exposure details',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('ear_infections', {
    section: 2,
    label: 'Frequent ear infections',
    careReportCritical: true,
    redFlag: true,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('ear_surgery', {
    section: 2,
    label: 'History of ear surgery',
    careReportCritical: true,
    redFlag: true,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('ear_surgery_details', {
    section: 2,
    label: 'Ear surgery details',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('ear_trauma_shape', {
    section: 2,
    label: 'Ear trauma or unusual ear shape',
    careReportCritical: true,
    redFlag: true,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('ear_trauma_shape_details', {
    section: 2,
    label: 'Ear trauma or shape details',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('tinnitus', {
    section: 2,
    label: 'Tinnitus',
    careReportCritical: true,
    redFlag: false,
    clinicallyRequired: false,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
  concept('dizziness_imbalance_falls', {
    section: 2,
    label: 'Dizziness, imbalance, or falls',
    careReportCritical: true,
    redFlag: true,
    clinicallyRequired: true,
    manyToOneFromSuno: false,
    waterloo3063Source: null,
  }),
]

const SECTION_IV_CONCEPTS: readonly IntakeConceptDefinition[] = MEDICAL_CONDITIONS.flatMap(
  (cond) => [
    concept(`medical_history.${cond.id}.present`, {
      section: 4,
      label: cond.label,
      careReportCritical: true,
      redFlag: false,
      clinicallyRequired: false,
      manyToOneFromSuno: false,
      waterloo3063Source: null,
    }),
    concept(`medical_history.${cond.id}.details`, {
      section: 4,
      label: `${cond.label} details`,
      careReportCritical: true,
      redFlag: false,
      clinicallyRequired: false,
      manyToOneFromSuno: false,
      waterloo3063Source: null,
    }),
    concept(`medical_history.${cond.id}.medication`, {
      section: 4,
      label: `${cond.label} medication`,
      careReportCritical: true,
      redFlag: false,
      clinicallyRequired: false,
      manyToOneFromSuno: false,
      waterloo3063Source: null,
    }),
  ],
)

/**
 * Append-only canonical Arrow Patient Intake concept catalog.
 *
 * Section III concepts (7 wellness concern rows + 11 DSSI-11 items) and
 * Waterloo 3063 field mappings are intentionally held under content gate
 * FLO45P-6 until Mark supplies MQ1 (published DSSI-11 text/bands/scoring) and
 * MQ2 (Megan's sheet and Waterloo 3063 mapping writeup).
 */
export const INTAKE_CONCEPT_CATALOG: readonly IntakeConceptDefinition[] = Object.freeze([
  ...SECTION_I_CONCEPTS,
  ...SECTION_II_CONCEPTS,
  ...SECTION_IV_CONCEPTS,
])

export const INTAKE_CONCEPT_KEYS: readonly AnswerPath[] = Object.freeze(
  INTAKE_CONCEPT_CATALOG.map((entry) => entry.key),
)

export type IntakeConceptKey = AnswerPath

export const INTAKE_CONCEPT_BY_KEY: ReadonlyMap<string, IntakeConceptDefinition> = new Map(
  INTAKE_CONCEPT_CATALOG.map((entry) => [entry.key, entry]),
)

export const CARE_REPORT_CRITICAL_CONCEPTS: readonly AnswerPath[] = Object.freeze(
  INTAKE_CONCEPT_CATALOG.filter((entry) => entry.careReportCritical).map((entry) => entry.key),
)

export const RED_FLAG_CONCEPTS: readonly AnswerPath[] = Object.freeze(
  INTAKE_CONCEPT_CATALOG.filter((entry) => entry.redFlag).map((entry) => entry.key),
)

/** Clinically required concepts per FLO45-7 (5 core + 6 Care Report critical red flags). */
export const CLINICALLY_REQUIRED_CONCEPTS: readonly AnswerPath[] = Object.freeze(
  INTAKE_CONCEPT_CATALOG.filter((entry) => entry.clinicallyRequired).map((entry) => entry.key),
)

export function isIntakeConceptKey(value: string): value is IntakeConceptKey {
  return INTAKE_CONCEPT_BY_KEY.has(value)
}

/**
 * Returns `true` only when every Care Report critical concept has an explicit
 * Waterloo 3063 field ID or confirmed `'no_source'` (AC2 / FLO45P-6).
 */
export function isConceptCatalogSourceComplete(
  catalog: readonly IntakeConceptDefinition[] = INTAKE_CONCEPT_CATALOG,
): boolean {
  const critical = catalog.filter((entry) => entry.careReportCritical)
  return critical.length > 0 && critical.every((entry) => entry.waterloo3063Source != null)
}
