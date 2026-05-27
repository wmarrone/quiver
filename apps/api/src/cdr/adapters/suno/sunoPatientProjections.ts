import type { CdrPatient } from '../../../entities/CdrPatient'
import type { CdrPatientPolicy } from '../../../entities/CdrPatientPolicy'
import { isRecord } from './guards'
import {
  sunoCommunicationMethodToQuiverCode,
  sunoPayerTypeToQuiverCode,
  sunoCrmSegmentToQuiverCode,
  sunoMaritalStatusToQuiverCode,
  sunoPersonTitleToQuiverCode,
  sunoPhoneTypeToQuiverCode,
  sunoPolicyholderRelationshipToQuiverCode,
  sunoPolicyRankToQuiverCode,
  sunoPolicyTypeToQuiverCode,
} from './sunoCodeSets'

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

/** Parses Suno decimal money strings (e.g. `"0.00"`) to integer cents for bigint columns. */
function parseMoneyStringToCents(v: unknown): string | null {
  if (typeof v !== 'string' || v.trim().length === 0) return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return String(Math.round(n * 100))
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
    title: sunoPersonTitleToQuiverCode(payload.title),
    dateOfBirth: trim(payload.birthdate) as string | null,
    sex: trim(payload.sex),
    gender,
    maritalStatus: sunoMaritalStatusToQuiverCode(payload.marital_status),
    email: trim(payload.email) ?? trim(payload.effective_email),
    phone: trim(payload.phone),
    phoneType: sunoPhoneTypeToQuiverCode(payload.phone_type),
    secondaryPhone: trim(payload.secondary_phone),
    secondaryPhoneType: sunoPhoneTypeToQuiverCode(payload.secondary_phone_type),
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
    preferredCommunicationMethod: sunoCommunicationMethodToQuiverCode(
      payload.preferred_communication_method,
    ),
    doNotEmail: payload.do_not_email === true,
    doNotMessage: payload.do_not_message === true,
    photoUrl: trim(payload.photo),
    crmSegment: sunoCrmSegmentToQuiverCode(payload.crm_segment),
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
 * Resolves the Suno patient id from an insurance-policy payload for linking to `cdr_patient.ehr_id`.
 * Suno may send `patient` as an object, bare id, or URL; `patient_id` is also accepted.
 */
export function extractSunoPolicyPatientEhrId(payload: unknown): string | null {
  if (!isRecord(payload)) return null

  const patient = payload.patient
  if (isRecord(patient)) {
    return numIdToString(patient.id)
  }
  if (typeof patient === 'number') {
    return numIdToString(patient)
  }
  if (typeof patient === 'string') {
    const fromUrl = patient.match(/\/patients\/(\d+)\/?/i)
    if (fromUrl != null) return fromUrl[1]!
    return numIdToString(patient)
  }

  return numIdToString(payload.patient_id)
}

/**
 * Maps a Suno `/v1/insurance-policies/` record into `cdr_patient_policy` discrete fields.
 *
 * Suno field naming: `policy_type` = plan type (POLICY_TYPES); `type` = coverage rank
 * (POLICY_RANKS). Do not swap these when projecting.
 */
export function projectCdrPatientPolicyFromSunoInsuranceV1(
  payload: unknown,
): Partial<CdrPatientPolicy> {
  if (!isRecord(payload)) return {}

  const insurer = payload.insurer

  let deactivatedAt: Date | null | undefined
  if (payload.is_active === false) {
    deactivatedAt = new Date()
  } else if (payload.is_active === true) {
    deactivatedAt = null
  }

  const out: Partial<CdrPatientPolicy> = {
    ehrId: numIdToString(payload.id),
    planName: trim(payload.plan_name),
    planNotes: typeof payload.notes === 'string' ? payload.notes : null,
    memberId: trim(payload.policyholder_member_id),
    groupNumber: trim(payload.policyholder_group_number),
    effectiveDate: trim(payload.effective_date) as string | null,
    expirationDate: trim(payload.expiration_date) as string | null,
    hearingBenefitAmountCents: parseMoneyStringToCents(payload.hearing_benefit),
    deductibleAmountCents: parseMoneyStringToCents(payload.deductible),
    copayAmountCents: parseMoneyStringToCents(payload.copay),
    hasHearingAidBenefit: payload.has_hearing_aid === true,
    policyType: sunoPolicyTypeToQuiverCode(payload.policy_type),
    policyRank: sunoPolicyRankToQuiverCode(payload.type),
    payerType: sunoPayerTypeToQuiverCode(payload.coverage_type),
    policyholderRelationship: sunoPolicyholderRelationshipToQuiverCode(
      payload.policyholder_relationship,
    ),
    carrierName: isRecord(insurer) ? trim(insurer.name) : null,
    payerId: isRecord(insurer) ? trim(insurer.payer_id) : null,
    ehrCarrierId: isRecord(insurer) ? numIdToString(insurer.id) : null,
  }

  if (deactivatedAt !== undefined) {
    out.deactivatedAt = deactivatedAt
  }

  const ehrUpdatedAt = parseEhrUpdatedAt(payload)
  if (ehrUpdatedAt) {
    out.ehrUpdatedAt = ehrUpdatedAt
  }

  // verified is tri-state on Suno: true (verified), false (explicitly not verified),
  // null/missing (never asked). Persist a real Date when true, clear when false; leave
  // existing value untouched only when Suno omits the field entirely.
  if (payload.verified === true) {
    out.verifiedAt = ehrUpdatedAt ?? new Date()
  } else if (payload.verified === false || payload.verified === null) {
    out.verifiedAt = null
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
