import type { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { sunoProductSubtypeToCode, sunoProductTypeToCode } from './sunoCodeSets'
import { isRecord } from './guards'
import { sunoEarLetterToCode } from './sunoEarSide'
import { applyEhrTimestamps } from './sunoEhrTimestamps'

function numIdToString(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  if (typeof v === 'string' && v.trim().length > 0) return v.trim()
  return null
}

function trim(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const t = s.trim()
  return t.length > 0 ? t : null
}

function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

export function extractSunoDevicePatientEhrId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return numIdToString(isRecord(payload.patient) ? payload.patient.id : null)
}

export function buildSunoDeviceSlimCapture(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const patientEhrId = extractSunoDevicePatientEhrId(payload)
  const out: Record<string, unknown> = {}
  const keys = [
    'id',
    'description',
    'display_name',
    'serial_number',
    'ear',
    'purchase_date',
    'delivered_at',
    'returned_at',
    'status',
    'type',
    'subtype',
    'is_active',
    'is_in_use',
    'notes',
    'manufacturer_warranty_expiration_date',
    'loss_damage_warranty_expiration_date',
    'extended_warranty_expiration_date',
    'service_plan_expiration_date',
  ] as const
  for (const key of keys) {
    if (key in payload) out[key] = payload[key]
  }
  if (patientEhrId != null) {
    out.patient = { id: patientEhrId }
  }
  return out
}

export function projectCdrPatientDeviceFromSunoV1(payload: unknown): Partial<CdrPatientDevice> {
  if (!isRecord(payload)) return {}
  const ehrId = numIdToString(payload.id)
  const model = trim(payload.description) ?? trim(payload.display_name)
  const serialNumber = trim(payload.serial_number)
  const ear = sunoEarLetterToCode(payload.ear)
  const observedAt =
    parseIsoDateTime(payload.delivered_at) ?? parseIsoDateTime(payload.purchase_date)
  let deactivatedAt = parseIsoDateTime(payload.returned_at)
  if (deactivatedAt == null && payload.is_active === false) {
    deactivatedAt = new Date()
  }
  const out: Partial<CdrPatientDevice> = {
    ehrId,
    model,
    serialNumber,
    ear,
    typeCode: sunoProductTypeToCode(payload.type),
    subtypeCode: sunoProductSubtypeToCode(payload.subtype),
    observedAt,
    deactivatedAt,
  }
  applyEhrTimestamps(payload, out)
  return out
}
