import type { CdrPatient } from '../../../entities/CdrPatient'
import type { CdrPatientPolicy } from '../../../entities/CdrPatientPolicy'
import { isRecord } from './guards'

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

/** Vendor record last-updated; excluded from dedup hash (see sunoPatientHashRecipe). */
const EHR_UPDATED_AT_KEYS = ['updated_at', 'modified_at', 'modified_on'] as const

function parseEhrUpdatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of EHR_UPDATED_AT_KEYS) {
    const parsed = parseIsoDateTime(payload[key])
    if (parsed) return parsed
  }
  return null
}

/**
 * Maps a Suno `/v1/patients/` patient object into `cdr_patient` discrete fields (no overlay).
 */
export function projectCdrPatientFromSunoV1(payload: unknown): Partial<CdrPatient> {
  if (!isRecord(payload)) return {}
  const preferredClinic = payload.preferred_clinic
  const preferredProvider = payload.preferred_provider

  const genderRaw = trim(payload.gender)
  const genderOther = trim(payload.gender_other)
  const gender = genderRaw ?? genderOther

  let deactivatedAt: Date | null | undefined
  if (payload.is_active === false) {
    deactivatedAt = new Date()
  } else if (payload.is_active === true) {
    deactivatedAt = null
  }

  const out: Partial<CdrPatient> = {
    ehrId: numIdToString(payload.id),
    givenName: trim(payload.first_name),
    familyName: trim(payload.last_name),
    middleName: trim(payload.middle_name),
    preferredName: trim(payload.preferred_name),
    displayFullName: trim(payload.full_name) ?? trim(payload.name),
    dateOfBirth: trim(payload.birthdate) as string | null,
    sex: trim(payload.sex),
    gender,
    email: trim(payload.email) ?? trim(payload.effective_email),
    phone: trim(payload.phone),
    addressLine1: trim(payload.street_address_1),
    addressLine2: trim(payload.street_address_2),
    city: trim(payload.city),
    state: trim(payload.state),
    country: trim(payload.country),
    postalCode: trim(payload.zip_code),
    preferredClinicEhrId: isRecord(preferredClinic) ? numIdToString(preferredClinic.id) : null,
    preferredProviderEhrId: numIdToString(preferredProvider),
  }

  if (deactivatedAt !== undefined) {
    out.deactivatedAt = deactivatedAt
  }

  const ehrUpdatedAt = parseEhrUpdatedAt(payload)
  if (ehrUpdatedAt) {
    out.ehrUpdatedAt = ehrUpdatedAt
  }

  return out
}

/**
 * Merges Suno `/api/patients/?query=…` overlay fields into a `cdr_patient` projection.
 * Safe to call with partial payloads; only known keys are read.
 */
export function mergeCdrPatientFromSunoApiOverlay(payload: unknown): Partial<CdrPatient> {
  if (!isRecord(payload)) return {}

  const referral = payload.referral_source
  const subReferral = payload.sub_referral_source
  const pcp = payload.primary_care_physician
  const referring = payload.referring_physician

  const out: Partial<CdrPatient> = {
    preferredCommunicationMethod:
      typeof payload.preferred_communication_method === 'number'
        ? payload.preferred_communication_method
        : null,
    doNotEmail: payload.do_not_email === true,
    doNotMessage: payload.do_not_message === true,
    photoUrl: trim(payload.photo),
    crmSegment: typeof payload.crm_segment === 'number' ? payload.crm_segment : null,
    unreadInboundMessageCount:
      typeof payload.unread_inbound_message_count === 'number'
        ? payload.unread_inbound_message_count
        : null,
  }

  const ehrUpdatedAt = parseEhrUpdatedAt(payload)
  if (ehrUpdatedAt) {
    out.ehrUpdatedAt = ehrUpdatedAt
  }

  if (isRecord(referral)) {
    out.referralSourceEhrId = numIdToString(referral.id)
    out.referralSourceName = trim(referral.name)
  }

  if (isRecord(subReferral)) {
    out.subReferralSourceEhrId = numIdToString(subReferral.id)
    out.subReferralSourceName = trim(subReferral.name)
  }

  if (isRecord(pcp)) {
    out.primaryCarePhysicianName = trim(pcp.full_name)
  }

  if (isRecord(referring)) {
    out.referringPhysicianName = trim(referring.full_name)
  }

  const prefProv = payload.preferred_provider
  if (isRecord(prefProv)) {
    out.preferredProviderEhrId = numIdToString(prefProv.id)
  }

  const prefClinic = payload.preferred_clinic
  if (isRecord(prefClinic)) {
    out.preferredClinicEhrId = numIdToString(prefClinic.id)
  }

  return out
}

/**
 * Maps Suno managed care plan (Hub `/api/patients` overlay) into `cdr_patient_policy` fields.
 */
export function projectManagedCarePolicyFromSunoApi(payload: unknown): Partial<CdrPatientPolicy> {
  if (!isRecord(payload)) return {}
  const plan = payload.managed_care_plan
  if (!isRecord(plan)) return {}

  const provider = plan.managed_care_provider
  const out: Partial<CdrPatientPolicy> = {
    ehrId: numIdToString(plan.id),
    planName: trim(plan.name),
    planNotes: typeof plan.notes === 'string' ? plan.notes : null,
    carrierName: isRecord(provider) ? trim(provider.name) : null,
  }

  return out
}
