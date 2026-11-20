import type { IdentitySignals } from './types.js'

export const SELECTED_CLINIC_KEY = 'selectedClinic'

const NAME_KEYS = ['name', 'label', 'display_name', 'displayName'] as const

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function pickScalar(
  obj: Record<string, unknown> | null,
  keys: readonly string[],
): string | undefined {
  if (!obj) return undefined
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return undefined
}

/**
 * Isolated world may read this one clinic key only. No key iteration.
 * Dock edge and size use a separate named key in dockPreference.ts.
 */
export function selectedClinicStorage(): Pick<Storage, 'getItem'> {
  return localStorage
}

export function readSelectedClinicRaw(
  storage: Pick<Storage, 'getItem'> = selectedClinicStorage(),
): string | null {
  return storage.getItem(SELECTED_CLINIC_KEY)
}

/**
 * Allowlist: practice.id, optional clinic id, clinic/practice name/label.
 * Extra keys (tokens, EIN, NPI, address, phone, email, billing) are dropped.
 */
export function mapSelectedClinic(
  raw: string | null,
): Pick<IdentitySignals, 'practice' | 'practiceId' | 'clinicId'> {
  if (!raw) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return {}
  }
  const root = asRecord(parsed)
  if (!root) return {}
  const practice = asRecord(root.practice)
  const clinic = asRecord(root.clinic)
  const practiceId = pickScalar(practice, ['id'])
  const clinicId = pickScalar(clinic, ['id']) ?? pickScalar(root, ['id', 'clinic_id', 'clinicId'])
  const practiceName =
    pickScalar(practice, NAME_KEYS) ?? pickScalar(clinic, NAME_KEYS) ?? pickScalar(root, NAME_KEYS)
  const out: Pick<IdentitySignals, 'practice' | 'practiceId' | 'clinicId'> = {}
  if (practiceId) out.practiceId = practiceId
  if (clinicId) out.clinicId = clinicId
  if (practiceName) out.practice = practiceName
  return out
}
