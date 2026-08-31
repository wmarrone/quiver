import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_MANAGED_CARE_PLAN_V1_HASH_VERSION = 1

const SUNO_V1_MANAGED_CARE_PLAN_HASH_KEYS: readonly string[] = ['id', 'name', 'is_active']

function trimString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.trim()
}

function projectProvider(raw: unknown): { id: unknown; name: unknown } | null {
  if (!isRecord(raw)) return null
  return {
    id: typeof raw.id === 'string' ? raw.id.trim() : raw.id,
    name: typeof raw.name === 'string' ? raw.name.trim() : raw.name,
  }
}

export function buildSunoManagedCarePlanV1HashInput(
  payload: unknown,
): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_MANAGED_CARE_PLAN_HASH_KEYS) {
    if (!(key in payload)) continue
    const raw = payload[key]
    if (typeof raw === 'string') {
      out[key] = trimString(raw)
    } else {
      out[key] = raw
    }
  }
  if ('managed_care_provider' in payload) {
    out.managed_care_provider = projectProvider(payload.managed_care_provider)
  }
  return out
}

export function hashSunoManagedCarePlanV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_MANAGED_CARE_PLAN_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoManagedCarePlanV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_MANAGED_CARE_PLAN_V1_HASH_VERSION, hashInput, hex }
}
