import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_CLINIC_V1_HASH_VERSION = 1

const SUNO_V1_CLINIC_HASH_KEYS: readonly string[] = [
  'id',
  'name',
  'display_name',
  'street_address_1',
  'street_address_2',
  'address_line1',
  'address_line2',
  'city',
  'state',
  'zip_code',
  'postal_code',
  'country',
  'phone',
  'phone_type',
  'email',
  'timezone',
  'is_active',
]

function trimString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.trim()
}

export function buildSunoClinicV1HashInput(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_CLINIC_HASH_KEYS) {
    if (!(key in payload)) continue
    const raw = payload[key]
    if (typeof raw === 'string') {
      out[key] = trimString(raw)
    } else {
      out[key] = raw
    }
  }
  return out
}

export function hashSunoClinicV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_CLINIC_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoClinicV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_CLINIC_V1_HASH_VERSION, hashInput, hex }
}
