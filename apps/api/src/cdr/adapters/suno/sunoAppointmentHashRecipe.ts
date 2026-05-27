import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_APPOINTMENT_V1_HASH_VERSION = 1

const SUNO_V1_APPOINTMENT_HASH_KEYS: readonly string[] = [
  'id',
  'start_moment',
  'end_moment',
  'status',
  'statuses',
  'type',
  'patient',
  'clinic',
  'staff_member',
  'notes',
  'outcome',
  'is_opportunity',
  'needs_reschedule',
  'rescheduled_appointment_id',
]

function trimString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.trim()
}

function pruneIdOnly(v: unknown): unknown {
  if (!isRecord(v)) return v
  return { id: v.id }
}

function canonicalizeStatuses(v: unknown): unknown {
  if (!Array.isArray(v)) return v
  const entries = v.flatMap((entry) => {
    if (!isRecord(entry)) return []
    return [{ value: entry.value, created_at: entry.created_at }]
  })
  entries.sort((a, b) => {
    const aTime = typeof a.created_at === 'string' ? a.created_at : ''
    const bTime = typeof b.created_at === 'string' ? b.created_at : ''
    return aTime.localeCompare(bTime)
  })
  return entries
}

export function buildSunoAppointmentV1HashInput(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_APPOINTMENT_HASH_KEYS) {
    if (!(key in payload)) continue
    const raw = payload[key]
    switch (key) {
      case 'type':
      case 'patient':
      case 'clinic':
      case 'staff_member':
        out[key] = pruneIdOnly(raw)
        break
      case 'statuses':
        out[key] = canonicalizeStatuses(raw)
        break
      default:
        if (typeof raw === 'string') {
          out[key] = trimString(raw)
        } else {
          out[key] = raw
        }
    }
  }
  return out
}

export function hashSunoAppointmentV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_APPOINTMENT_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoAppointmentV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_APPOINTMENT_V1_HASH_VERSION, hashInput, hex }
}
