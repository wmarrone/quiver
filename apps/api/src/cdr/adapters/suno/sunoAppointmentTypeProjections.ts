import type { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { isRecord } from './guards'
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

function parseTinyInt(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v
  return null
}

/** Parses Suno `HH:MM:SS` duration strings to seconds. */
export function parseHmsToSeconds(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0) return null
  const parts = value.split(':')
  if (parts.length !== 3) return null
  const hours = Number(parts[0])
  const minutes = Number(parts[1])
  const seconds = Number(parts[2])
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null
  }
  if (hours < 0 || minutes < 0 || seconds < 0 || minutes >= 60 || seconds >= 60) {
    return null
  }
  return hours * 3600 + minutes * 60 + seconds
}

export function projectCdrAppointmentTypeFromSunoV1(payload: unknown): Partial<CdrAppointmentType> {
  if (!isRecord(payload)) return {}
  const name = trim(payload.name)
  if (name == null) return {}

  const out: Partial<CdrAppointmentType> = {
    ehrId: numIdToString(payload.id),
    name,
    color: trim(payload.color),
    defaultDurationSeconds: parseHmsToSeconds(payload.default_duration),
    isWebSchedule: payload.is_web_schedule === true,
    ehrGeneralType: parseTinyInt(payload.general_type),
    ehrPatientVisibility: parseTinyInt(payload.patient_visibility),
    // quiverAppointmentTypeKey and payerChannel intentionally omitted — SME mapping deferred
  }

  applyEhrTimestamps(payload, out)
  return out
}
