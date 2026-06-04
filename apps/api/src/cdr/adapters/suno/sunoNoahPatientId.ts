import { isRecord } from './guards'
import type { SunoClient } from './SunoClient'

function trimId(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  return null
}

/**
 * Some Suno patient detail payloads expose an alternate id in metadata. The NOAH sessions
 * route uses the same numeric list `id` as Postman (`/v1/patients/{id}/noah-sessions/`); this
 * helper is only used when that call returns zero sessions.
 */
export function extractSunoNoahSessionsPatientEhrId(
  payload: unknown,
  listPatientEhrId: string,
): string | null {
  if (!isRecord(payload)) return null
  const noahId = trimId(payload.noah_patient_id)
  if (noahId != null && noahId !== listPatientEhrId && noahId.includes('-')) {
    return noahId
  }
  return null
}

export async function collectNoahSessionsForPatient(
  client: SunoClient,
  listPatientEhrId: string,
): Promise<{ sessions: unknown[]; noahSessionsPatientEhrId: string }> {
  async function pull(patientEhrId: string): Promise<unknown[]> {
    const sessions: unknown[] = []
    for await (const session of client.listNoahSessionsForPatient(patientEhrId)) {
      sessions.push(session)
    }
    return sessions
  }

  let noahSessionsPatientEhrId = listPatientEhrId
  let sessions = await pull(listPatientEhrId)

  if (sessions.length === 0) {
    try {
      const detail = await client.getPatient(listPatientEhrId)
      const alternate = extractSunoNoahSessionsPatientEhrId(detail, listPatientEhrId)
      if (alternate != null) {
        const retry = await pull(alternate)
        if (retry.length > 0) {
          sessions = retry
          noahSessionsPatientEhrId = alternate
        }
      }
    } catch {
      // keep empty sessions; stats will show zero sessions
    }
  }

  return { sessions, noahSessionsPatientEhrId }
}
