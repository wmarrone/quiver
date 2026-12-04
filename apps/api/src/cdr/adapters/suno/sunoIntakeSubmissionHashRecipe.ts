import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import type { ParsedSunoSubmissionAnswer } from './sunoIntakeParser'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or normalization changes (see `cdr_source_capture.hash_version`). */
export const SUNO_INTAKE_SUBMISSION_V1_HASH_VERSION = 1

const SUNO_V1_INTAKE_SUBMISSION_HASH_KEYS: readonly string[] = [
  'id',
  'submission_id',
  'form_id',
  'form',
  'patient_id',
  'patient',
  'appointment_id',
  'appointment',
  'status',
  'submission_status',
  'submitted_at',
  'completed_at',
  'updated_at',
  'answers',
  'responses',
  'fields',
]

export function buildSunoIntakeSubmissionV1HashInput(
  payload: unknown,
): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const out: Record<string, unknown> = {}
  for (const key of SUNO_V1_INTAKE_SUBMISSION_HASH_KEYS) {
    if (!(key in payload)) continue
    out[key] = payload[key]
  }
  return out
}

export function hashSunoIntakeSubmissionV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_INTAKE_SUBMISSION_V1_HASH_VERSION
  hashInput: Record<string, unknown> | null
  hex: string
} {
  const hashInput = buildSunoIntakeSubmissionV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_INTAKE_SUBMISSION_V1_HASH_VERSION, hashInput, hex }
}

function normalizeRawAnswerValue(value: unknown): unknown {
  if (value == null) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    const items = value
      .map((item) => normalizeRawAnswerValue(item))
      .filter((item) => item !== null)
    if (items.length === 0) return null
    items.sort((a, b) => {
      const sa = JSON.stringify(canonicalizeJson(a))
      const sb = JSON.stringify(canonicalizeJson(b))
      return sa < sb ? -1 : sa > sb ? 1 : 0
    })
    return items
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      const normalized = normalizeRawAnswerValue(value[key])
      if (normalized !== null) {
        out[key] = normalized
      }
    }
    return Object.keys(out).length > 0 ? out : null
  }
  return null
}

/**
 * Deterministic SHA-256 digest over all normalized raw Suno submission answer items
 * (clinical answers, header fields, consent responses, DSSI-11 items, and unmapped items).
 *
 * Strictly independent of mapping versions (`header_roles_json`, `concept_mappings_json`,
 * `consent_mappings_json`), `hash_version`, and `raw_payload` (BH221C-1 / Plan R2).
 */
export function computeCanonicalRawAnswersSha256(
  answers: readonly Pick<ParsedSunoSubmissionAnswer, 'questionId' | 'rawValue'>[],
): string {
  const normalizedEntries: Array<readonly [string, unknown]> = []
  for (const answer of answers) {
    const normalized = normalizeRawAnswerValue(answer.rawValue)
    if (normalized === null) continue
    normalizedEntries.push([answer.questionId, normalized])
  }
  normalizedEntries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const canonical = canonicalizeJson(normalizedEntries)
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

/**
 * Deterministic SHA-256 digest of a canonical `answers` map.
 */
export function computeCanonicalAnswersSha256(answers: Record<string, unknown>): string {
  const canonical = canonicalizeJson(answers)
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}
