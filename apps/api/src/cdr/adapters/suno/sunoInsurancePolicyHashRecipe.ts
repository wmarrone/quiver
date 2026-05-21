import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_INSURANCE_POLICY_V1_HASH_VERSION = 1

/**
 * Top-level `/v1/insurance-policies/` keys included in dedup hash input.
 * Excludes `patient` (deduped separately), card image URLs, and vendor timestamps.
 */
const SUNO_V1_INSURANCE_POLICY_HASH_KEYS: readonly string[] = [
  'id',
  'policyholder_member_id',
  'plan_name',
  'is_active',
  'type',
  'hearing_benefit',
  'deductible',
  'copay',
  'has_hearing_aid',
  'policyholder_relationship',
  'policyholder_first_name',
  'policyholder_last_name',
  'policyholder_middle_name',
  'policyholder_sex',
  'policyholder_birthdate',
  'policyholder_employer_name',
  'policyholder_group_number',
  'policyholder_address_not_provided',
  'policyholder_street_address_1',
  'policyholder_street_address_2',
  'policyholder_city',
  'policyholder_state',
  'policyholder_country',
  'policyholder_zip_code',
  'policyholder_phone',
  'notes',
  'insurer_phone_number',
  'coverage_type',
  'insurer',
  'effective_date',
  'expiration_date',
  'policy_type',
  'verified',
]

function trimString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.trim()
}

function pruneInsurer(v: unknown): unknown {
  if (!isRecord(v)) return v
  return {
    id: v.id,
    name: trimString(v.name),
    payer_id: trimString(v.payer_id),
  }
}

/**
 * Builds the canonical JSON object hashed for `ehr_record_kind = patient_policy`
 * (Suno v1 insurance-policies shape).
 */
export function buildSunoInsurancePolicyV1HashInput(
  payload: unknown,
): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_INSURANCE_POLICY_HASH_KEYS) {
    if (!(key in payload)) continue
    const raw = payload[key]
    if (key === 'insurer') {
      out[key] = pruneInsurer(raw)
      continue
    }
    if (typeof raw === 'string') {
      out[key] = trimString(raw)
    } else {
      out[key] = raw
    }
  }
  return out
}

export function hashSunoInsurancePolicyV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_INSURANCE_POLICY_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoInsurancePolicyV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_INSURANCE_POLICY_V1_HASH_VERSION, hashInput, hex }
}
