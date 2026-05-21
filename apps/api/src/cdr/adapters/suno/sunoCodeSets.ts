import {
  COMMUNICATION_METHOD_BY_KEY,
  COVERAGE_TYPE_BY_KEY,
  CRM_SEGMENT_BY_KEY,
  MARITAL_STATUS_BY_KEY,
  PERSON_TITLE_BY_KEY,
  PHONE_TYPE_BY_KEY,
  POLICYHOLDER_RELATIONSHIP_BY_KEY,
  POLICY_RANK_BY_KEY,
  POLICY_TYPE_BY_KEY,
  type CommunicationMethodKey,
  type CoverageTypeKey,
  type CrmSegmentKey,
  type MaritalStatusKey,
  type PersonTitleKey,
  type PhoneTypeKey,
  type PolicyholderRelationshipKey,
  type PolicyRankKey,
  type PolicyTypeKey,
} from '@quiver/types'

/**
 * Vendor-fixed numeric code sets that Suno serves on patient payloads (Hub
 * `/api/patients` overlay and partner `/v1/patients`). These are **not**
 * clinic-modifiable in Suno, so we treat them as a stable lookup and translate
 * to Quiver-normalized keys at ingest time. CDR fact tables store the Quiver
 * code (see `packages/types/src/{phoneTypes,personTitles,maritalStatuses,
 * communicationMethods,crmSegments}.ts`) — never the Suno id.
 *
 * Source: Suno integration notes, confirmed during patient-sync work; bump
 * `SUNO_CODE_SET_VERSION` when Suno publishes a new value so adapter changes
 * remain auditable.
 *
 * Insurance-policy code sets (`policy_type`, `type`, `coverage_type`,
 * `policyholder_relationship`) are documented in the CDR patient-policy Suno
 * plan; provisional Hub UI captures are marked in comments below.
 */

export const SUNO_CODE_SET_VERSION = 2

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

/** `policy_type` — plan/product type (Hub UI: policy-type). Provisional Apr 2026 UI capture. */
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

/** `type` — coverage rank (Hub UI: type). Provisional Apr 2026 UI capture. */
export const SUNO_POLICY_RANKS: readonly SunoCodeEntry<PolicyRankKey>[] = [
  { sunoCode: 1, label: 'Primary', quiverKey: 'primary' },
  { sunoCode: 2, label: 'Secondary', quiverKey: 'secondary' },
  { sunoCode: 3, label: 'Tertiary', quiverKey: 'tertiary' },
  { sunoCode: 99, label: 'Other', quiverKey: 'other' },
]
export const SUNO_POLICY_RANK_BY_CODE = indexBySunoCode(SUNO_POLICY_RANKS)

/** `coverage_type` — pending Suno code-set confirmation. */
export const SUNO_COVERAGE_TYPES: readonly SunoCodeEntry<CoverageTypeKey>[] = [
  { sunoCode: 99, label: 'Other', quiverKey: 'other' },
]
export const SUNO_COVERAGE_TYPE_BY_CODE = indexBySunoCode(SUNO_COVERAGE_TYPES)

/** `policyholder_relationship` — pending Suno code-set confirmation. */
export const SUNO_POLICYHOLDER_RELATIONSHIPS: readonly SunoCodeEntry<PolicyholderRelationshipKey>[] =
  [{ sunoCode: 0, label: 'Self', quiverKey: 'self' }]
export const SUNO_POLICYHOLDER_RELATIONSHIP_BY_CODE = indexBySunoCode(
  SUNO_POLICYHOLDER_RELATIONSHIPS,
)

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
export function sunoCoverageTypeToQuiverKey(raw: unknown): CoverageTypeKey | null {
  return lookupQuiverKey(SUNO_COVERAGE_TYPE_BY_CODE, raw)
}
export function sunoPolicyholderRelationshipToQuiverKey(
  raw: unknown,
): PolicyholderRelationshipKey | null {
  return lookupQuiverKey(SUNO_POLICYHOLDER_RELATIONSHIP_BY_CODE, raw)
}

/**
 * Convenience helpers returning the **numeric Quiver code** that should be
 * written to the corresponding `cdr_patient` column. The projection layer
 * persists the Quiver code so vendor-specific numbering never leaks past the
 * adapter boundary.
 */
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
export function sunoCoverageTypeToQuiverCode(raw: unknown): number | null {
  const key = sunoCoverageTypeToQuiverKey(raw)
  return key ? (COVERAGE_TYPE_BY_KEY.get(key)?.code ?? null) : null
}
export function sunoPolicyholderRelationshipToQuiverCode(raw: unknown): number | null {
  const key = sunoPolicyholderRelationshipToQuiverKey(raw)
  return key ? (POLICYHOLDER_RELATIONSHIP_BY_KEY.get(key)?.code ?? null) : null
}
