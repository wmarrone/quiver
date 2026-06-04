import { createHash } from 'node:crypto'
import { isRecord } from './guards'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_PATIENT_V1_HASH_VERSION = 1

/**
 * Top-level v1 patient keys included in dedup hash input.
 * Emergency / tertiary emergency blocks are intentionally omitted (plan §0).
 */
const SUNO_V1_PATIENT_HASH_KEYS: readonly string[] = [
  'id',
  'practice',
  'first_name',
  'middle_name',
  'last_name',
  'preferred_name',
  'title',
  'suffix',
  'name',
  'full_name',
  'birthdate',
  'sex',
  'gender',
  'gender_other',
  'marital_status',
  'phone',
  'email',
  'street_address_1',
  'street_address_2',
  'city',
  'state',
  'zip_code',
  'country',
  'secondary_phone',
  'secondary_phone_type',
  'secondary_email',
  'secondary_street_address_1',
  'secondary_street_address_2',
  'secondary_city',
  'secondary_state',
  'secondary_zip_code',
  'secondary_country',
  'preferred_provider',
  'preferred_clinic',
  'is_active',
  'primary_contact_notes',
  'secondary_contact_notes',
  'phone_type',
  'effective_email',
  'ssn',
  'health_card_number',
  'employment_status',
  'employer_name',
]

function trimString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.trim()
}

function prunePractice(v: unknown): unknown {
  if (!isRecord(v)) return v
  return {
    id: v.id,
    name: trimString(v.name),
    timezone: trimString(v.timezone),
  }
}

function prunePreferredClinic(v: unknown): unknown {
  if (!isRecord(v)) return v
  return {
    id: v.id,
    name: trimString(v.name),
    display_name: trimString(v.display_name),
    timezone: trimString(v.timezone),
    city: trimString(v.city),
    state: trimString(v.state),
    zip_code: trimString(v.zip_code),
    country: trimString(v.country),
  }
}

/**
 * Builds the canonical JSON object hashed for `ehr_record_kind = patient` (Suno v1 list/detail shape).
 */
export function buildSunoPatientV1HashInput(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_PATIENT_HASH_KEYS) {
    if (!(key in payload)) continue
    const raw = payload[key]
    if (key === 'practice') {
      out[key] = prunePractice(raw)
      continue
    }
    if (key === 'preferred_clinic') {
      out[key] = prunePreferredClinic(raw)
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

export function canonicalizeJson(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJson(item))
  }
  const o = value as Record<string, unknown>
  const sortedKeys = Object.keys(o).sort()
  const next: Record<string, unknown> = {}
  for (const k of sortedKeys) {
    next[k] = canonicalizeJson(o[k])
  }
  return next
}

export function hashSunoPatientV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_PATIENT_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoPatientV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_PATIENT_V1_HASH_VERSION, hashInput, hex }
}
