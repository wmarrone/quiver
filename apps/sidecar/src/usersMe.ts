import type { IdentitySignals } from './types.js'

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
 * Allowlist from an already-loaded staff profile object.
 * Copies staff id, email, optional display name, practice id/name.
 * Drops role, groups, default_clinic, tokens, and every other key.
 */
export function mapUsersMeCache(
  raw: unknown,
): Pick<IdentitySignals, 'staff' | 'staffId' | 'staffEmail' | 'practice' | 'practiceId'> {
  const root = asRecord(raw)
  if (!root) return {}
  const practice = asRecord(root.practice)
  const first = pickScalar(root, ['first_name', 'firstName'])
  const last = pickScalar(root, ['last_name', 'lastName'])
  const display = [first, last].filter(Boolean).join(' ').trim() || pickScalar(root, NAME_KEYS)
  const out: Pick<IdentitySignals, 'staff' | 'staffId' | 'staffEmail' | 'practice' | 'practiceId'> =
    {}
  const staffId = pickScalar(root, ['id'])
  const staffEmail = pickScalar(root, ['email'])
  const practiceId = pickScalar(practice, ['id'])
  const practiceName = pickScalar(practice, NAME_KEYS)
  if (staffId) out.staffId = staffId
  if (staffEmail) out.staffEmail = staffEmail
  if (display) out.staff = display
  if (practiceId) out.practiceId = practiceId
  if (practiceName) out.practice = practiceName
  return out
}

export function composeIdentitySignals(
  fromClinic: Pick<IdentitySignals, 'practice' | 'practiceId' | 'clinicId'>,
  fromStaff: Pick<IdentitySignals, 'staff' | 'staffId' | 'staffEmail' | 'practice' | 'practiceId'>,
): IdentitySignals {
  const out: IdentitySignals = {}
  const practice = fromClinic.practice ?? fromStaff.practice
  const practiceId = fromClinic.practiceId ?? fromStaff.practiceId
  if (practice) out.practice = practice
  if (practiceId) out.practiceId = practiceId
  if (fromClinic.clinicId) out.clinicId = fromClinic.clinicId
  if (fromStaff.staff) out.staff = fromStaff.staff
  if (fromStaff.staffId) out.staffId = fromStaff.staffId
  if (fromStaff.staffEmail) out.staffEmail = fromStaff.staffEmail
  return out
}
