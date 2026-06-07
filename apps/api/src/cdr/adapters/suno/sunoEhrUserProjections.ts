import type { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { isRecord } from './guards'
import { applyEhrTimestamps } from './sunoEhrTimestamps'

function trim(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const t = s.trim()
  return t.length > 0 ? t : null
}

function numIdToString(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  if (typeof v === 'string' && v.trim().length > 0) return v.trim()
  return null
}

function buildFullName(payload: Record<string, unknown>): string | null {
  const direct = trim(payload.full_name) ?? trim(payload.name)
  if (direct) return direct
  const first = trim(payload.first_name)
  const last = trim(payload.last_name)
  if (first && last) return `${first} ${last}`
  return first ?? last
}

/**
 * Maps a Suno `/v1/staff/` record into `cdr_ehr_user` discrete fields.
 */
export function projectCdrEhrUserFromSunoV1(payload: unknown): Partial<CdrEhrUser> {
  if (!isRecord(payload)) return {}

  const out: Partial<CdrEhrUser> = {
    ehrId: numIdToString(payload.id),
    givenName: trim(payload.first_name),
    familyName: trim(payload.last_name),
    fullName: buildFullName(payload),
    email: trim(payload.email),
    phone: trim(payload.phone),
    title: trim(payload.title),
    credentials: trim(payload.credentials) ?? trim(payload.professional_credentials),
    roleCode: trim(payload.role) ?? trim(payload.user_type),
    isProvider:
      payload.is_provider === true ||
      payload.is_audiologist === true ||
      payload.role === 'provider' ||
      payload.user_type === 'provider',
  }

  applyEhrTimestamps(payload, out)

  if (payload.is_active === false) {
    out.deactivatedAt = out.ehrUpdatedAt ?? new Date()
  } else if (payload.is_active === true) {
    out.deactivatedAt = null
  }

  return out
}
