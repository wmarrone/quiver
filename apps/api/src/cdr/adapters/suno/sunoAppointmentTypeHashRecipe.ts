import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_APPOINTMENT_TYPE_V1_HASH_VERSION = 1

const SUNO_V1_APPOINTMENT_TYPE_HASH_KEYS: readonly string[] = [
  'id',
  'name',
  'color',
  'default_duration',
  'general_type',
  'is_web_schedule',
  'patient_visibility',
  'is_clinic_schedule',
  'limit_to_appointment_blocks',
  'ws_title',
  'ws_description',
  'ws_configuration',
]

function trimString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.trim()
}

export function buildSunoAppointmentTypeV1HashInput(
  payload: unknown,
): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_APPOINTMENT_TYPE_HASH_KEYS) {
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

export function hashSunoAppointmentTypeV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_APPOINTMENT_TYPE_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoAppointmentTypeV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_APPOINTMENT_TYPE_V1_HASH_VERSION, hashInput, hex }
}
