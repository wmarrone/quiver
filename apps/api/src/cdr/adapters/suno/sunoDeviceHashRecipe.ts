import { createHash } from 'node:crypto'
import { canonicalizeJson } from './sunoPatientHashRecipe'
import { buildSunoDeviceSlimCapture } from './sunoDeviceProjections'

export const SUNO_DEVICE_V1_HASH_VERSION = 1

const DEVICE_HASH_KEYS = [
  'id',
  'description',
  'display_name',
  'serial_number',
  'ear',
  'purchase_date',
  'delivered_at',
  'returned_at',
  'status',
  'type',
  'subtype',
  'is_active',
  'is_in_use',
  'notes',
  'patient',
] as const

export function buildSunoDeviceV1HashInput(payload: unknown): Record<string, unknown> | null {
  const slim = buildSunoDeviceSlimCapture(payload)
  if (slim == null) return null
  const out: Record<string, unknown> = {}
  for (const key of DEVICE_HASH_KEYS) {
    if (key in slim) out[key] = slim[key]
  }
  return out
}

export function hashSunoDeviceV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_DEVICE_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoDeviceV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_DEVICE_V1_HASH_VERSION, hashInput, hex }
}
