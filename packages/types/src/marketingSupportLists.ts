import { emailDomainField } from './schemas/_fields.js'
import {
  QUIVER_APPOINTMENT_TYPES,
  type QuiverAppointmentTypeKey,
} from './quiverAppointmentTypes.js'

export const MARKETING_SUPPORT_LIST_STATUSES = ['draft', 'active', 'paused'] as const
export type MarketingSupportListStatus = (typeof MARKETING_SUPPORT_LIST_STATUSES)[number]

export const MARKETING_SUPPORT_LIST_RUN_STATUSES = ['completed', 'failed'] as const
export type MarketingSupportListRunStatus = (typeof MARKETING_SUPPORT_LIST_RUN_STATUSES)[number]

export const MARKETING_SUPPORT_LIST_ACTIVATION_CHANNELS = [
  'csv_manual',
  'webhook',
  'manual',
  'otp',
] as const
export type MarketingSupportListActivationChannel =
  (typeof MARKETING_SUPPORT_LIST_ACTIVATION_CHANNELS)[number]

export const MARKETING_SUPPORT_LIST_EVENT_KEYS = [
  'fitting_completed',
  'haf_completed',
  'ha_fit',
  'appointment_completed',
] as const
export type MarketingSupportListEventKey = (typeof MARKETING_SUPPORT_LIST_EVENT_KEYS)[number]

export const MARKETING_SUPPORT_LIST_PREDICATE_TYPES = [
  'event_delay',
  'appointment_status',
  'appointment_types',
  'age_min',
  'has_hearing_aid_fit',
  'not_returned',
  'no_future_appointment_within',
  'exclude_email_domains',
] as const
export type MarketingSupportListPredicateType =
  (typeof MARKETING_SUPPORT_LIST_PREDICATE_TYPES)[number]

/** Closed list of email-host patterns on one exclude rule. */
export const MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT = 32

export const MARKETING_SUPPORT_LIST_COLUMN_SOURCES = [
  'patient',
  'visit',
  'device',
  'location',
  'provider',
] as const
export type MarketingSupportListColumnSource =
  (typeof MARKETING_SUPPORT_LIST_COLUMN_SOURCES)[number]

export type MarketingSupportListColumnDef = {
  readonly key: string
  readonly token: string
  readonly header: string
  readonly source: MarketingSupportListColumnSource
  readonly phiClass: 'identity' | 'contact' | 'clinical' | 'flag'
}

/**
 * Inc-001 allowlist (C2 / C7). Denied: ehr_id, serials, notes/raw, secondary_phone, street.
 */
export const MARKETING_SUPPORT_LIST_COLUMNS = [
  {
    key: 'patient.slug',
    token: 'patient.slug',
    header: 'Patient slug',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.given_name',
    token: 'patient.given_name',
    header: 'First name',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.family_name',
    token: 'patient.family_name',
    header: 'Last name',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.preferred_name',
    token: 'patient.preferred_name',
    header: 'Preferred name',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.display_full_name',
    token: 'patient.display_full_name',
    header: 'Full name',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.date_of_birth',
    token: 'patient.date_of_birth',
    header: 'Date of birth',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.email',
    token: 'patient.email',
    header: 'Email',
    source: 'patient',
    phiClass: 'contact',
  },
  {
    key: 'patient.phone',
    token: 'patient.phone',
    header: 'Phone',
    source: 'patient',
    phiClass: 'contact',
  },
  {
    key: 'patient.do_not_email',
    token: 'patient.do_not_email',
    header: 'Do not email',
    source: 'patient',
    phiClass: 'flag',
  },
  {
    key: 'patient.do_not_message',
    token: 'patient.do_not_message',
    header: 'Do not message',
    source: 'patient',
    phiClass: 'flag',
  },
  {
    key: 'patient.city',
    token: 'patient.city',
    header: 'City',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.state',
    token: 'patient.state',
    header: 'State',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'patient.postal_code',
    token: 'patient.postal_code',
    header: 'Postal code',
    source: 'patient',
    phiClass: 'identity',
  },
  {
    key: 'visit.slug',
    token: 'visit.slug',
    header: 'Visit slug',
    source: 'visit',
    phiClass: 'clinical',
  },
  {
    key: 'visit.status',
    token: 'visit.status',
    header: 'Visit status',
    source: 'visit',
    phiClass: 'clinical',
  },
  {
    key: 'visit.scheduled_at',
    token: 'visit.scheduled_at',
    header: 'Visit date',
    source: 'visit',
    phiClass: 'clinical',
  },
  {
    key: 'visit.ended_at',
    token: 'visit.ended_at',
    header: 'Visit ended',
    source: 'visit',
    phiClass: 'clinical',
  },
  {
    key: 'visit.type_name',
    token: 'visit.type_name',
    header: 'Visit type',
    source: 'visit',
    phiClass: 'clinical',
  },
  {
    key: 'visit.quiver_type_key',
    token: 'visit.quiver_type_key',
    header: 'Quiver visit type',
    source: 'visit',
    phiClass: 'clinical',
  },
  {
    key: 'visit.location_name',
    token: 'visit.location_name',
    header: 'Location',
    source: 'location',
    phiClass: 'clinical',
  },
  {
    key: 'visit.provider_name',
    token: 'visit.provider_name',
    header: 'Provider',
    source: 'provider',
    phiClass: 'clinical',
  },
  {
    key: 'device.type_code',
    token: 'device.type_code',
    header: 'Device type',
    source: 'device',
    phiClass: 'clinical',
  },
  {
    key: 'device.observed_at',
    token: 'device.observed_at',
    header: 'Device observed',
    source: 'device',
    phiClass: 'clinical',
  },
] as const satisfies readonly MarketingSupportListColumnDef[]

export type MarketingSupportListColumnKey = (typeof MARKETING_SUPPORT_LIST_COLUMNS)[number]['key']

export const MARKETING_SUPPORT_LIST_COLUMN_KEYS = MARKETING_SUPPORT_LIST_COLUMNS.map((c) => c.key)

export const MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS = [
  'ehr_id',
  'patient.ehr_id',
  'serial',
  'device.serial',
  'serial_number',
  'notes',
  'visit.notes',
  'outcome_notes',
  'patient_feedback_text',
  'secondary_phone',
  'patient.secondary_phone',
  'address_line1',
  'address_line2',
  'patient.address_line1',
  'patient.address_line2',
] as const

/** C2 minimal default: slug + name / DOB / visit type+date / email / phone. */
export const MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS = [
  'patient.slug',
  'patient.given_name',
  'patient.family_name',
  'patient.date_of_birth',
  'visit.type_name',
  'visit.scheduled_at',
  'patient.email',
  'patient.phone',
] as const satisfies readonly MarketingSupportListColumnKey[]

export const FITTING_QUIVER_TYPE_KEYS = [
  'fitting',
  'test_and_fit',
] as const satisfies readonly QuiverAppointmentTypeKey[]

export const QUIVER_APPOINTMENT_TYPE_KEYS = QUIVER_APPOINTMENT_TYPES.map((t) => t.key)

export function isMarketingSupportListColumnKey(
  value: string,
): value is MarketingSupportListColumnKey {
  return (MARKETING_SUPPORT_LIST_COLUMN_KEYS as readonly string[]).includes(value)
}

export function marketingSupportListColumnByKey(
  key: MarketingSupportListColumnKey,
): (typeof MARKETING_SUPPORT_LIST_COLUMNS)[number] {
  const found = MARKETING_SUPPORT_LIST_COLUMNS.find((c) => c.key === key)
  if (found == null) {
    throw new Error(`Unknown marketing support list column: ${key}`)
  }
  return found
}

/**
 * `example.com` is that host. `*.example.com` is any host under it.
 * A leading `@` is stripped. A star in any other place is rejected.
 */
export function normalizeEmailDomainPattern(raw: string): string | null {
  let value = raw.trim().toLowerCase()
  if (value.startsWith('@')) value = value.slice(1).trim()
  if (value.length === 0) return null
  if (value.includes('*') && !value.startsWith('*.')) return null
  const wildcard = value.startsWith('*.')
  const host = wildcard ? value.slice(2) : value
  if (host.length === 0 || host.includes('*')) return null
  const parsed = emailDomainField.safeParse(host)
  if (!parsed.success) return null
  return wildcard ? `*.${parsed.data}` : parsed.data
}

/** Host after the last @. Blank and unreadable addresses have no host. */
export function emailHost(email: string | null | undefined): string | null {
  if (email == null) return null
  const trimmed = email.trim()
  if (trimmed.length === 0) return null
  const at = trimmed.lastIndexOf('@')
  if (at < 0 || at === trimmed.length - 1) return null
  const host = trimmed
    .slice(at + 1)
    .trim()
    .toLowerCase()
  if (host.length === 0) return null
  return host
}

export function emailIsBlank(email: string | null | undefined): boolean {
  return email == null || email.trim().length === 0
}

/** Exact host, or any deeper host when the pattern is `*.example.com`. */
export function emailHostMatchesPattern(host: string, pattern: string): boolean {
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1)
    return host.length > suffix.length && host.endsWith(suffix)
  }
  return host === pattern
}

export function visitTriggerKey(visitId: string | number): string {
  return `visit:${String(visitId)}`
}

export function deviceTriggerKey(deviceId: string | number): string {
  return `device:${String(deviceId)}`
}
