import type { CdrVisit } from '../../../entities/CdrVisit'
import { isRecord } from './guards'
import { sunoAppointmentStatusToVisitStatusKey } from './sunoCodeSets'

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

function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

const EHR_UPDATED_AT_KEYS = ['updated_at', 'modified_at', 'modified_on'] as const

function parseEhrUpdatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of EHR_UPDATED_AT_KEYS) {
    const parsed = parseIsoDateTime(payload[key])
    if (parsed) return parsed
  }
  return null
}

function extractNestedId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return numIdToString(payload.id)
}

function firstStatusTimelineMoment(
  payload: Record<string, unknown>,
  statusCode: number,
): Date | null {
  const statuses = payload.statuses
  if (!Array.isArray(statuses)) return null
  let earliest: Date | null = null
  for (const entry of statuses) {
    if (!isRecord(entry)) continue
    if (entry.value !== statusCode) continue
    const at = parseIsoDateTime(entry.created_at)
    if (at == null) continue
    if (earliest == null || at.getTime() < earliest.getTime()) {
      earliest = at
    }
  }
  return earliest
}

export function extractSunoAppointmentPatientEhrId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return extractNestedId(payload.patient)
}

export function extractSunoAppointmentClinicEhrId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return extractNestedId(payload.clinic)
}

export function extractSunoAppointmentProviderEhrId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return extractNestedId(payload.staff_member)
}

export function extractSunoAppointmentTypeEhrId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return extractNestedId(payload.type)
}

export function projectCdrVisitFromSunoAppointmentV1(payload: unknown): Partial<CdrVisit> {
  if (!isRecord(payload)) return {}

  const statusKey = sunoAppointmentStatusToVisitStatusKey(payload.status)
  const ehrStatusCode = parseTinyInt(payload.status)

  let deactivatedAt: Date | null | undefined
  if (payload.is_active === false) {
    deactivatedAt = new Date()
  } else if (statusKey === 'canceled') {
    deactivatedAt = new Date()
  } else if (ehrStatusCode != null) {
    deactivatedAt = null
  }

  return {
    ehrId: numIdToString(payload.id),
    scheduledAt: parseIsoDateTime(payload.start_moment),
    scheduledEndAt: parseIsoDateTime(payload.end_moment),
    startedAt: firstStatusTimelineMoment(payload, 5),
    endedAt: firstStatusTimelineMoment(payload, 99),
    status: statusKey,
    ehrStatusCode,
    ehrOutcomeCode: parseTinyInt(payload.outcome),
    ehrProviderId: extractSunoAppointmentProviderEhrId(payload),
    ehrAppointmentTypeId: extractSunoAppointmentTypeEhrId(payload),
    notes: trim(payload.notes),
    ehrUpdatedAt: parseEhrUpdatedAt(payload),
    deactivatedAt,
  }
}
