import { createHash } from 'node:crypto'
import { canonicalizeJson } from './sunoPatientHashRecipe'
import type { SunoNoahActionSlimCapture } from './sunoNoahActionSlimCapture'

export const SUNO_NOAH_ACTION_V1_HASH_VERSION = 1

export function buildSunoNoahActionV1HashInput(
  capture: SunoNoahActionSlimCapture,
): Record<string, unknown> {
  return {
    id: capture.id,
    action_id: capture.action_id,
    action_date: capture.action_date,
    data_type: capture.data_type,
    patient_id: capture._session.patient_id,
    session_id: capture._session.session_id,
    normalized: capture.normalized,
  }
}

export function hashSunoNoahActionV1Capture(capture: SunoNoahActionSlimCapture): {
  hashVersion: typeof SUNO_NOAH_ACTION_V1_HASH_VERSION
  hashInput: Record<string, unknown>
  hex: string
} {
  const hashInput = buildSunoNoahActionV1HashInput(capture)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_NOAH_ACTION_V1_HASH_VERSION, hashInput, hex }
}
