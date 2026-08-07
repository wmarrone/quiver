import {
  emailField,
  normalizeUsPhone,
  normalizeUsPostalCode,
  normalizeUsState,
} from '@quiver/types'
import type { Location } from '../../../entities/Location'
import { isRecord } from './guards'
import { sunoPhoneTypeToQuiverCode } from './sunoCodeSets'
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

/** Drop unparseable values to null — never throw (one bad clinic must not fail harvest). */
function softNormalizeState(raw: string | null): string | null {
  if (raw == null) return null
  const r = normalizeUsState(raw)
  return r.ok ? r.value : null
}

function softNormalizePostal(raw: string | null): string | null {
  if (raw == null) return null
  const r = normalizeUsPostalCode(raw)
  return r.ok ? r.value : null
}

function softNormalizePhone(raw: string | null): { phone: string | null; phoneExt: string | null } {
  if (raw == null) return { phone: null, phoneExt: null }
  const r = normalizeUsPhone(raw)
  if (!r.ok || r.value == null) return { phone: null, phoneExt: null }
  return { phone: r.value.e164, phoneExt: r.value.ext }
}

function softNormalizeEmail(raw: string | null): string | null {
  if (raw == null) return null
  const parsed = emailField.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** Descriptive Location fields seeded from an EHR clinic on first create only. */
export type SunoClinicLocationSeed = Pick<
  Location,
  | 'name'
  | 'addressLine1'
  | 'addressLine2'
  | 'city'
  | 'state'
  | 'country'
  | 'postalCode'
  | 'phone'
  | 'phoneExt'
  | 'phoneType'
  | 'email'
>

/**
 * Full clinic projection: EHR identity/snapshot for `location_ehr_link` plus
 * descriptive fields for seeding a new operational Location.
 */
export type SunoClinicProjection = SunoClinicLocationSeed & {
  ehrId: string | null
  /** Raw EHR-reported name for the link snapshot. */
  ehrName: string | null
  ehrUpdatedAt: Date | null
  ehrCreatedAt: Date | null
  /**
   * Soft-deactivation of the EHR clinic record — drives
   * `location_ehr_link.deactivated_at`, not `location.deactivated_at`.
   * Omitted when the payload does not include `is_active`.
   */
  ehrDeactivatedAt?: Date | null
}

/**
 * Maps a Suno `/v1/clinics/` clinic object into harvest projection fields.
 * Caller seeds a Location from the descriptive fields on insert only, and
 * always upserts a `location_ehr_link` from the EHR identity/snapshot fields.
 *
 * `country` defaults to `'US'`: Suno ships free-form strings like
 * "United States of America" that cannot be safely truncated to a 2-letter code,
 * and the current Suno partner footprint is US-only. When we onboard a vendor
 * that ships ISO-3166 alpha-2 codes (or non-US clinics), extend this to map
 * `payload.country` through a normalizer instead.
 *
 * Phone/state/postal/email are normalized to platform standards; unparseable
 * values become null rather than failing the harvest.
 */
export function projectLocationFromSunoClinicV1(payload: unknown): SunoClinicProjection {
  if (!isRecord(payload)) {
    return {
      ehrId: null,
      ehrName: null,
      ehrUpdatedAt: null,
      ehrCreatedAt: null,
      name: 'Clinic',
      addressLine1: null,
      addressLine2: null,
      city: null,
      state: null,
      country: 'US',
      postalCode: null,
      phone: null,
      phoneExt: null,
      phoneType: null,
      email: null,
    }
  }

  const name = trim(payload.display_name) ?? trim(payload.name) ?? 'Clinic'
  const phoneNorm = softNormalizePhone(trim(payload.phone))
  const out: SunoClinicProjection = {
    ehrId: numIdToString(payload.id),
    ehrName: name,
    ehrUpdatedAt: null,
    ehrCreatedAt: null,
    name,
    addressLine1: trim(payload.street_address_1) ?? trim(payload.address_line1),
    addressLine2: trim(payload.street_address_2) ?? trim(payload.address_line2),
    city: trim(payload.city),
    state: softNormalizeState(trim(payload.state)),
    country: 'US',
    postalCode: softNormalizePostal(trim(payload.zip_code) ?? trim(payload.postal_code)),
    phone: phoneNorm.phone,
    phoneExt: phoneNorm.phoneExt,
    phoneType: sunoPhoneTypeToQuiverCode(payload.phone_type),
    email: softNormalizeEmail(trim(payload.email)),
  }

  const timestamps: { ehrUpdatedAt?: Date | null; ehrCreatedAt?: Date | null } = {}
  applyEhrTimestamps(payload, timestamps)
  out.ehrUpdatedAt = timestamps.ehrUpdatedAt ?? null
  out.ehrCreatedAt = timestamps.ehrCreatedAt ?? null

  if (payload.is_active === false) {
    out.ehrDeactivatedAt = out.ehrUpdatedAt ?? new Date()
  } else if (payload.is_active === true) {
    out.ehrDeactivatedAt = null
  }

  return out
}
