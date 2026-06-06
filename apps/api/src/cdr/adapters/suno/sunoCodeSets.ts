import {
  APPOINTMENT_STATUS_BY_KEY,
  COMMUNICATION_METHOD_BY_KEY,
  CONTACT_RELATIONSHIP_BY_KEY,
  CRM_SEGMENT_BY_KEY,
  PRODUCT_SUBTYPE_BY_KEY,
  PRODUCT_TYPE_BY_KEY,
  MARITAL_STATUS_BY_KEY,
  PAYER_TYPE_BY_KEY,
  PERSON_TITLE_BY_KEY,
  PHONE_TYPE_BY_KEY,
  POLICYHOLDER_RELATIONSHIP_BY_KEY,
  POLICY_RANK_BY_KEY,
  POLICY_TYPE_BY_KEY,
  type AppointmentStatusKey,
  type CommunicationMethodKey,
  type ContactRelationshipKey,
  type CrmSegmentKey,
  type ProductSubtypeKey,
  type ProductTypeKey,
  type MaritalStatusKey,
  type PayerTypeKey,
  type PersonTitleKey,
  type PhoneTypeKey,
  type PolicyholderRelationshipKey,
  type PolicyRankKey,
  type PolicyTypeKey,
} from '@quiver/types'

/**
 * Vendor-fixed numeric code sets that Suno serves on patient and policy payloads.
 * Translated to Quiver-normalized keys/codes at ingest — CDR fact tables never
 * store raw Suno integers.
 *
 * Source: Suno code-set reference (May 2026). Bump `SUNO_CODE_SET_VERSION` when
 * Suno publishes a new value.
 *
 * Suno field `coverage_type` on insurance policies maps to Quiver `payer_type`
 * (misleading vendor name — see PAYER_TYPES).
 */

export const SUNO_CODE_SET_VERSION = 5

export interface SunoCodeEntry<Key extends string> {
  readonly sunoCode: number
  readonly label: string
  readonly quiverKey: Key
}

function indexBySunoCode<Key extends string>(
  entries: readonly SunoCodeEntry<Key>[],
): ReadonlyMap<number, SunoCodeEntry<Key>> {
  return new Map(entries.map((entry) => [entry.sunoCode, entry]))
}

/** `phone_type` / `secondary_phone_type` — Suno's identical 1/2/3 enumeration. */
export const SUNO_PHONE_TYPES: readonly SunoCodeEntry<PhoneTypeKey>[] = [
  { sunoCode: 1, label: 'Mobile', quiverKey: 'mobile' },
  { sunoCode: 2, label: 'Landline', quiverKey: 'landline' },
  { sunoCode: 3, label: 'Work', quiverKey: 'work' },
]
export const SUNO_PHONE_TYPE_BY_CODE = indexBySunoCode(SUNO_PHONE_TYPES)

/** `title` — patient honorific prefix; values 1=Dr, 2=Mr, 3=Mrs, 4=Ms. */
export const SUNO_PERSON_TITLES: readonly SunoCodeEntry<PersonTitleKey>[] = [
  { sunoCode: 1, label: 'Dr', quiverKey: 'dr' },
  { sunoCode: 2, label: 'Mr', quiverKey: 'mr' },
  { sunoCode: 3, label: 'Mrs', quiverKey: 'mrs' },
  { sunoCode: 4, label: 'Ms', quiverKey: 'ms' },
]
export const SUNO_PERSON_TITLE_BY_CODE = indexBySunoCode(SUNO_PERSON_TITLES)

/** `marital_status` — Suno uses sparse codes (1..6, 99). */
export const SUNO_MARITAL_STATUSES: readonly SunoCodeEntry<MaritalStatusKey>[] = [
  { sunoCode: 1, label: 'Single', quiverKey: 'single' },
  { sunoCode: 2, label: 'Married', quiverKey: 'married' },
  { sunoCode: 3, label: 'Divorced', quiverKey: 'divorced' },
  { sunoCode: 4, label: 'Domestic Partner', quiverKey: 'domestic_partner' },
  { sunoCode: 5, label: 'Legally Separated', quiverKey: 'legally_separated' },
  { sunoCode: 6, label: 'Widowed', quiverKey: 'widowed' },
  { sunoCode: 99, label: 'Other', quiverKey: 'other' },
]
export const SUNO_MARITAL_STATUS_BY_CODE = indexBySunoCode(SUNO_MARITAL_STATUSES)

/** `preferred_communication_method` — patient channel preference. */
export const SUNO_COMMUNICATION_METHODS: readonly SunoCodeEntry<CommunicationMethodKey>[] = [
  { sunoCode: 1, label: 'Text/SMS', quiverKey: 'text_sms' },
  { sunoCode: 2, label: 'Email', quiverKey: 'email' },
  { sunoCode: 3, label: 'Voice Call', quiverKey: 'voice_call' },
  { sunoCode: 4, label: 'Direct Mail', quiverKey: 'direct_mail' },
  { sunoCode: 5, label: 'Do Not Contact', quiverKey: 'do_not_contact' },
  { sunoCode: 6, label: 'Fax', quiverKey: 'fax' },
]
export const SUNO_COMMUNICATION_METHOD_BY_CODE = indexBySunoCode(SUNO_COMMUNICATION_METHODS)

/** `crm_segment` — Suno hearing-aid lifecycle bucket. */
export const SUNO_CRM_SEGMENTS: readonly SunoCodeEntry<CrmSegmentKey>[] = [
  { sunoCode: 1, label: 'Prospect', quiverKey: 'prospect' },
  { sunoCode: 2, label: 'Not Converted', quiverKey: 'not_converted' },
  { sunoCode: 3, label: 'HA User', quiverKey: 'ha_user' },
  { sunoCode: 4, label: 'End of Warranty', quiverKey: 'end_of_warranty' },
]
export const SUNO_CRM_SEGMENT_BY_CODE = indexBySunoCode(SUNO_CRM_SEGMENTS)

/** `policy_type` — plan/product type. */
export const SUNO_POLICY_TYPES: readonly SunoCodeEntry<PolicyTypeKey>[] = [
  { sunoCode: 1, label: 'Commercial', quiverKey: 'commercial' },
  { sunoCode: 2, label: 'PPO', quiverKey: 'ppo' },
  { sunoCode: 3, label: 'HMO', quiverKey: 'hmo' },
  { sunoCode: 4, label: 'EPO', quiverKey: 'epo' },
  { sunoCode: 5, label: 'POS', quiverKey: 'pos' },
  { sunoCode: 6, label: 'SNP', quiverKey: 'snp' },
  { sunoCode: 7, label: 'Medicaid', quiverKey: 'medicaid' },
  { sunoCode: 8, label: 'Workers Compensation', quiverKey: 'workers_compensation' },
  { sunoCode: 9, label: 'Third Party', quiverKey: 'third_party' },
  { sunoCode: 10, label: 'Medicare', quiverKey: 'medicare' },
  { sunoCode: 11, label: 'Supplement', quiverKey: 'supplement' },
  { sunoCode: 12, label: 'HDHP', quiverKey: 'hdhp' },
]
export const SUNO_POLICY_TYPE_BY_CODE = indexBySunoCode(SUNO_POLICY_TYPES)

/** `type` — coverage rank (primary / secondary / tertiary). */
export const SUNO_POLICY_RANKS: readonly SunoCodeEntry<PolicyRankKey>[] = [
  { sunoCode: 1, label: 'Primary', quiverKey: 'primary' },
  { sunoCode: 2, label: 'Secondary', quiverKey: 'secondary' },
  { sunoCode: 3, label: 'Tertiary', quiverKey: 'tertiary' },
  { sunoCode: 99, label: 'Other', quiverKey: 'other' },
]
export const SUNO_POLICY_RANK_BY_CODE = indexBySunoCode(SUNO_POLICY_RANKS)

/** Suno `coverage_type` → Quiver payer program category (`payer_type` column). */
export const SUNO_PAYER_TYPES: readonly SunoCodeEntry<PayerTypeKey>[] = [
  { sunoCode: 1, label: 'Medicare', quiverKey: 'medicare' },
  { sunoCode: 2, label: 'Medicaid', quiverKey: 'medicaid' },
  { sunoCode: 3, label: 'TRICARE', quiverKey: 'tricare' },
  { sunoCode: 4, label: 'CHAMPVA', quiverKey: 'champva' },
  { sunoCode: 5, label: 'Group Health Plan', quiverKey: 'group_health_plan' },
  { sunoCode: 6, label: 'FECA Black Lung', quiverKey: 'feca_black_lung' },
  { sunoCode: 99, label: 'Other', quiverKey: 'other' },
]
export const SUNO_PAYER_TYPE_BY_CODE = indexBySunoCode(SUNO_PAYER_TYPES)

/** `policyholder_relationship` — 0-based on insurance policies. */
export const SUNO_POLICYHOLDER_RELATIONSHIPS: readonly SunoCodeEntry<PolicyholderRelationshipKey>[] =
  [
    { sunoCode: 0, label: 'Self', quiverKey: 'self' },
    { sunoCode: 1, label: 'Spouse', quiverKey: 'spouse' },
    { sunoCode: 2, label: 'Sibling', quiverKey: 'sibling' },
    { sunoCode: 3, label: 'Parent', quiverKey: 'parent' },
    { sunoCode: 4, label: 'Child', quiverKey: 'child' },
    { sunoCode: 5, label: 'Partner', quiverKey: 'partner' },
    { sunoCode: 6, label: 'Caregiver', quiverKey: 'caregiver' },
    { sunoCode: 99, label: 'Other', quiverKey: 'other' },
  ]
export const SUNO_POLICYHOLDER_RELATIONSHIP_BY_CODE = indexBySunoCode(
  SUNO_POLICYHOLDER_RELATIONSHIPS,
)

/** `contact_relationship` — emergency / responsible party (superset of policyholder). */
export const SUNO_CONTACT_RELATIONSHIPS: readonly SunoCodeEntry<ContactRelationshipKey>[] = [
  { sunoCode: 0, label: 'Self', quiverKey: 'self' },
  { sunoCode: 1, label: 'Spouse', quiverKey: 'spouse' },
  { sunoCode: 2, label: 'Sibling', quiverKey: 'sibling' },
  { sunoCode: 3, label: 'Parent', quiverKey: 'parent' },
  { sunoCode: 4, label: 'Child', quiverKey: 'child' },
  { sunoCode: 5, label: 'Partner', quiverKey: 'partner' },
  { sunoCode: 6, label: 'Caregiver', quiverKey: 'caregiver' },
  { sunoCode: 7, label: 'Friend', quiverKey: 'friend' },
  { sunoCode: 8, label: 'Grandchild', quiverKey: 'grandchild' },
  { sunoCode: 9, label: 'Guardian', quiverKey: 'guardian' },
  { sunoCode: 10, label: 'Relative', quiverKey: 'relative' },
  { sunoCode: 99, label: 'Other', quiverKey: 'other' },
]
export const SUNO_CONTACT_RELATIONSHIP_BY_CODE = indexBySunoCode(SUNO_CONTACT_RELATIONSHIPS)

/** Appointment `status` — 0-based; maps to `cdr_visit.status` string keys. */
export const SUNO_APPOINTMENT_STATUSES: readonly SunoCodeEntry<AppointmentStatusKey>[] = [
  { sunoCode: 0, label: 'Draft', quiverKey: 'draft' },
  { sunoCode: 1, label: 'Unconfirmed', quiverKey: 'unconfirmed' },
  { sunoCode: 2, label: 'Confirmed', quiverKey: 'confirmed' },
  { sunoCode: 3, label: 'Canceled', quiverKey: 'canceled' },
  { sunoCode: 4, label: 'No Show', quiverKey: 'no_show' },
  { sunoCode: 5, label: 'Arrived', quiverKey: 'arrived' },
  { sunoCode: 6, label: 'Ready', quiverKey: 'ready' },
  { sunoCode: 7, label: 'Rescheduled', quiverKey: 'rescheduled' },
  { sunoCode: 99, label: 'Completed', quiverKey: 'completed' },
]
export const SUNO_APPOINTMENT_STATUS_BY_CODE = indexBySunoCode(SUNO_APPOINTMENT_STATUSES)

/** `type` on `/v1/devices/` and CSV `Type` — Suno product category (1-based). */
export const SUNO_PRODUCT_TYPES: readonly SunoCodeEntry<ProductTypeKey>[] = [
  { sunoCode: 1, label: 'Service', quiverKey: 'service' },
  { sunoCode: 2, label: 'Hearing Aid', quiverKey: 'hearing_aid' },
  { sunoCode: 3, label: 'Accessory', quiverKey: 'accessory' },
  { sunoCode: 4, label: 'Fee', quiverKey: 'fee' },
  { sunoCode: 5, label: 'Supply', quiverKey: 'supply' },
  { sunoCode: 6, label: 'Cochlear Implant', quiverKey: 'cochlear_implant' },
]
export const SUNO_PRODUCT_TYPE_BY_CODE = indexBySunoCode(SUNO_PRODUCT_TYPES)

/** `subtype` on `/v1/devices/` and CSV `Subtype` — Suno product subcategory. */
export const SUNO_PRODUCT_SUBTYPES: readonly SunoCodeEntry<ProductSubtypeKey>[] = [
  { sunoCode: 1, label: 'Receiver', quiverKey: 'receiver' },
  { sunoCode: 2, label: 'Earmold', quiverKey: 'earmold' },
  { sunoCode: 3, label: 'Tube', quiverKey: 'tube' },
  { sunoCode: 4, label: 'Dome', quiverKey: 'dome' },
  { sunoCode: 5, label: 'Battery', quiverKey: 'battery' },
  { sunoCode: 6, label: 'Charger', quiverKey: 'charger' },
  { sunoCode: 7, label: 'Warranty', quiverKey: 'warranty' },
  { sunoCode: 8, label: 'Repair', quiverKey: 'repair' },
  { sunoCode: 9, label: 'Remote', quiverKey: 'remote' },
  { sunoCode: 10, label: 'Shipping & Handling', quiverKey: 'shipping_handling' },
  { sunoCode: 11, label: 'Exam', quiverKey: 'exam' },
  { sunoCode: 12, label: 'Restocking', quiverKey: 'restocking' },
  { sunoCode: 13, label: 'Service Plan', quiverKey: 'service_plan' },
  { sunoCode: 999, label: 'Other', quiverKey: 'other' },
]
export const SUNO_PRODUCT_SUBTYPE_BY_CODE = indexBySunoCode(SUNO_PRODUCT_SUBTYPES)

export interface SunoLabelEntry<Key extends string> {
  readonly label: string
  readonly quiverKey: Key
}

function indexByLabel<Key extends string>(
  entries: readonly SunoLabelEntry<Key>[],
): ReadonlyMap<string, SunoLabelEntry<Key>> {
  return new Map(entries.map((entry) => [entry.label, entry]))
}

/** CSV / payment display labels for product `type` (must match Suno export strings). */
export const SUNO_PRODUCT_TYPE_LABELS: readonly SunoLabelEntry<ProductTypeKey>[] =
  SUNO_PRODUCT_TYPES.map(({ label, quiverKey }) => ({ label, quiverKey }))

export const SUNO_PRODUCT_TYPE_LABEL_BY_NAME = indexByLabel(SUNO_PRODUCT_TYPE_LABELS)

/** CSV / payment display labels for product `subtype`. */
export const SUNO_PRODUCT_SUBTYPE_LABELS: readonly SunoLabelEntry<ProductSubtypeKey>[] =
  SUNO_PRODUCT_SUBTYPES.map(({ label, quiverKey }) => ({ label, quiverKey }))

export const SUNO_PRODUCT_SUBTYPE_LABEL_BY_NAME = indexByLabel(SUNO_PRODUCT_SUBTYPE_LABELS)

function lookupQuiverKey<Key extends string>(
  table: ReadonlyMap<number, SunoCodeEntry<Key>>,
  raw: unknown,
): Key | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return null
  return table.get(raw)?.quiverKey ?? null
}

export function sunoPhoneTypeToQuiverKey(raw: unknown): PhoneTypeKey | null {
  return lookupQuiverKey(SUNO_PHONE_TYPE_BY_CODE, raw)
}
export function sunoPersonTitleToQuiverKey(raw: unknown): PersonTitleKey | null {
  return lookupQuiverKey(SUNO_PERSON_TITLE_BY_CODE, raw)
}
export function sunoMaritalStatusToQuiverKey(raw: unknown): MaritalStatusKey | null {
  return lookupQuiverKey(SUNO_MARITAL_STATUS_BY_CODE, raw)
}
export function sunoCommunicationMethodToQuiverKey(raw: unknown): CommunicationMethodKey | null {
  return lookupQuiverKey(SUNO_COMMUNICATION_METHOD_BY_CODE, raw)
}
export function sunoCrmSegmentToQuiverKey(raw: unknown): CrmSegmentKey | null {
  return lookupQuiverKey(SUNO_CRM_SEGMENT_BY_CODE, raw)
}
export function sunoPolicyTypeToQuiverKey(raw: unknown): PolicyTypeKey | null {
  return lookupQuiverKey(SUNO_POLICY_TYPE_BY_CODE, raw)
}
export function sunoPolicyRankToQuiverKey(raw: unknown): PolicyRankKey | null {
  return lookupQuiverKey(SUNO_POLICY_RANK_BY_CODE, raw)
}
export function sunoPayerTypeToQuiverKey(raw: unknown): PayerTypeKey | null {
  return lookupQuiverKey(SUNO_PAYER_TYPE_BY_CODE, raw)
}
export function sunoPolicyholderRelationshipToQuiverKey(
  raw: unknown,
): PolicyholderRelationshipKey | null {
  return lookupQuiverKey(SUNO_POLICYHOLDER_RELATIONSHIP_BY_CODE, raw)
}
export function sunoContactRelationshipToQuiverKey(raw: unknown): ContactRelationshipKey | null {
  return lookupQuiverKey(SUNO_CONTACT_RELATIONSHIP_BY_CODE, raw)
}
export function sunoAppointmentStatusToQuiverKey(raw: unknown): AppointmentStatusKey | null {
  return lookupQuiverKey(SUNO_APPOINTMENT_STATUS_BY_CODE, raw)
}

function trimLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length > 0 ? t : null
}

function lookupLabelKey<Key extends string>(
  table: ReadonlyMap<string, SunoLabelEntry<Key>>,
  raw: unknown,
): Key | null {
  const label = trimLabel(raw)
  if (label == null) return null
  return table.get(label)?.quiverKey ?? null
}

export function sunoProductTypeToKey(raw: unknown): ProductTypeKey | null {
  return lookupQuiverKey(SUNO_PRODUCT_TYPE_BY_CODE, raw)
}

export function sunoProductSubtypeToKey(raw: unknown): ProductSubtypeKey | null {
  return lookupQuiverKey(SUNO_PRODUCT_SUBTYPE_BY_CODE, raw)
}

export function sunoProductTypeLabelToKey(raw: unknown): ProductTypeKey | null {
  return lookupLabelKey(SUNO_PRODUCT_TYPE_LABEL_BY_NAME, raw)
}

export function sunoProductSubtypeLabelToKey(raw: unknown): ProductSubtypeKey | null {
  return lookupLabelKey(SUNO_PRODUCT_SUBTYPE_LABEL_BY_NAME, raw)
}

export function sunoProductTypeToCode(raw: unknown): string | null {
  const key = sunoProductTypeToKey(raw)
  return key ? (PRODUCT_TYPE_BY_KEY.get(key)?.code ?? null) : null
}

export function sunoProductSubtypeToCode(raw: unknown): string | null {
  const key = sunoProductSubtypeToKey(raw)
  return key ? (PRODUCT_SUBTYPE_BY_KEY.get(key)?.code ?? null) : null
}

export function sunoProductTypeLabelToCode(raw: unknown): string | null {
  const key = sunoProductTypeLabelToKey(raw)
  return key ? (PRODUCT_TYPE_BY_KEY.get(key)?.code ?? null) : null
}

export function sunoProductSubtypeLabelToCode(raw: unknown): string | null {
  const key = sunoProductSubtypeLabelToKey(raw)
  return key ? (PRODUCT_SUBTYPE_BY_KEY.get(key)?.code ?? null) : null
}

/** @deprecated Use sunoProductTypeToCode */
export function sunoDeviceTypeToQuiverCode(raw: unknown): string | null {
  return sunoProductTypeToCode(raw)
}

/** @deprecated Use sunoProductSubtypeToCode */
export function sunoDeviceSubtypeToQuiverCode(raw: unknown): string | null {
  return sunoProductSubtypeToCode(raw)
}

export function sunoPhoneTypeToQuiverCode(raw: unknown): number | null {
  const key = sunoPhoneTypeToQuiverKey(raw)
  return key ? (PHONE_TYPE_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoPersonTitleToQuiverCode(raw: unknown): number | null {
  const key = sunoPersonTitleToQuiverKey(raw)
  return key ? (PERSON_TITLE_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoMaritalStatusToQuiverCode(raw: unknown): number | null {
  const key = sunoMaritalStatusToQuiverKey(raw)
  return key ? (MARITAL_STATUS_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoCommunicationMethodToQuiverCode(raw: unknown): number | null {
  const key = sunoCommunicationMethodToQuiverKey(raw)
  return key ? (COMMUNICATION_METHOD_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoCrmSegmentToQuiverCode(raw: unknown): number | null {
  const key = sunoCrmSegmentToQuiverKey(raw)
  return key ? (CRM_SEGMENT_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoPolicyTypeToQuiverCode(raw: unknown): number | null {
  const key = sunoPolicyTypeToQuiverKey(raw)
  return key ? (POLICY_TYPE_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoPolicyRankToQuiverCode(raw: unknown): number | null {
  const key = sunoPolicyRankToQuiverKey(raw)
  return key ? (POLICY_RANK_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoPayerTypeToQuiverCode(raw: unknown): number | null {
  const key = sunoPayerTypeToQuiverKey(raw)
  return key ? (PAYER_TYPE_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoPolicyholderRelationshipToQuiverCode(raw: unknown): number | null {
  const key = sunoPolicyholderRelationshipToQuiverKey(raw)
  return key ? (POLICYHOLDER_RELATIONSHIP_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoContactRelationshipToQuiverCode(raw: unknown): number | null {
  const key = sunoContactRelationshipToQuiverKey(raw)
  return key ? (CONTACT_RELATIONSHIP_BY_KEY.get(key)?.code ?? null) : null
}

/** Returns Quiver status key for `cdr_visit.status` (varchar), not a numeric code. */
export function sunoAppointmentStatusToVisitStatusKey(raw: unknown): AppointmentStatusKey | null {
  const key = sunoAppointmentStatusToQuiverKey(raw)
  return key && APPOINTMENT_STATUS_BY_KEY.has(key) ? key : null
}
