import { createHash } from 'node:crypto'
import { isRecord } from './guards'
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

/**
 * Deterministic SHA-256 digest of a snapshot's canonical `answers` map (Bob item 1).
 * Independent of `raw_payload`, `hash_version`, and `header_roles_json` so
 * re-ingesting identical clinical answers never creates a duplicate snapshot version.
 */
export function computeCanonicalAnswersSha256(answers: Record<string, unknown>): string {
  const canonical = canonicalizeJson(answers)
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}
