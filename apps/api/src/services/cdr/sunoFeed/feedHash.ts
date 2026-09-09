import { createHash } from 'node:crypto'
import { canonicalizeJson } from '../../../cdr/adapters/suno/sunoPatientHashRecipe'
import { cellAt, headerIndex } from './csvRow'

export const SUNO_PATIENT_FEED_HASH_VERSION = 1
export const SUNO_VISIT_FEED_HASH_VERSION = 1

const PATIENT_FEED_HASH_KEYS = [
  'practice_id',
  'patient_id',
  'patient_full_name',
  'patient_first_name',
  'patient_last_name',
  'patient_primary_phone',
  'patient_primary_address_street_1',
  'patient_primary_address_street_2',
  'patient_primary_address_city',
  'patient_primary_address_state',
  'patient_primary_address_country',
  'patient_primary_address_zip_code',
  'patient_email_address',
  'patient_dob',
  'clinic_id',
  'patient_discarded_at',
] as const

const VISIT_FEED_HASH_KEYS = [
  'practice_id',
  'patient_id',
  'appointment_id',
  'clinic_id',
  'appointment_date',
  'appointment_start_time',
  'appointment_end_time',
  'appointment_type',
  'appointment_status',
  'is_opportunity',
  'referral_source',
  'sub_referral_source',
  'outcome',
  'outcome_reason',
  'outcome_notes',
  'companion_present',
  'hearing_aid_demo_performed',
  'companion_type',
  'companion_name',
  'patient_feedback_rating',
  'patient_feedback_text',
  'appointment_created_by',
  'appointment_assigned_tags',
  'appointment_discarded_at',
] as const

function hashRow(
  headers: readonly string[],
  fields: readonly string[],
  keys: readonly string[],
  version: number,
): { hex: string; hashVersion: number } {
  const index = headerIndex(headers)
  const input: Record<string, string> = {}
  for (const key of keys) {
    input[key] = cellAt(fields, index, key)
  }
  const hex = createHash('sha256').update(JSON.stringify(canonicalizeJson(input))).digest('hex')
  return { hex, hashVersion: version }
}

export function hashSunoPatientFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashRow(headers, fields, PATIENT_FEED_HASH_KEYS, SUNO_PATIENT_FEED_HASH_VERSION)
}

export function hashSunoVisitFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): { hex: string; hashVersion: number } {
  return hashRow(headers, fields, VISIT_FEED_HASH_KEYS, SUNO_VISIT_FEED_HASH_VERSION)
}
