import type { CdrClinic } from '../../../entities/CdrClinic'
import { isRecord } from './guards'
import { sunoPhoneTypeToQuiverCode } from './sunoCodeSets'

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

function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

const EHR_UPDATED_AT_KEYS = ['updated_at', 'modified_at', 'modified_on'] as const

function parseEhrUpdatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of EHR_UPDATED_AT_KEYS) {
    const parsed = parseIsoDateTime(payload[key])
    if (parsed) return parsed
  }
  return null
}

/**
 * Maps a Suno `/v1/clinics/` clinic object into `cdr_clinic` discrete fields.
 */
export function projectCdrClinicFromSunoV1(payload: unknown): Partial<CdrClinic> {
  if (!isRecord(payload)) return {}

  const out: Partial<CdrClinic> = {
    ehrId: numIdToString(payload.id),
    name: trim(payload.display_name) ?? trim(payload.name),
    addressLine1: trim(payload.street_address_1) ?? trim(payload.address_line1),
    addressLine2: trim(payload.street_address_2) ?? trim(payload.address_line2),
    city: trim(payload.city),
    state: trim(payload.state),
    country: trim(payload.country)?.slice(0, 2) ?? null,
    postalCode: trim(payload.zip_code) ?? trim(payload.postal_code),
    phone: trim(payload.phone),
    phoneType: sunoPhoneTypeToQuiverCode(payload.phone_type),
    email: trim(payload.email),
    ehrUpdatedAt: parseEhrUpdatedAt(payload),
  }

  if (payload.is_active === false) {
    out.deactivatedAt = parseEhrUpdatedAt(payload) ?? new Date()
  } else if (payload.is_active === true) {
    out.deactivatedAt = null
  }

  return out
}
