/**
 * NOAH ES Knowledge Base practice export parser.
 *
 * Spike findings (2026-06-01-withdemo, org 8):
 * - pt:Action envelope has only TypeOfData, Description, ActionDate, LastModifiedDate, PublicData
 * - No action GUID in export (0/6049) — measures get ehr_id noah-kb:{hash}
 * - Nested pt:Patient > pt:Patient structure; skip blocks with zero actions
 * - TypeOfData spellings vary ("Real Ear Messurement" typo preserved)
 * - File sizes 4–15 MB; v1 upload one file per import (50 MB limit)
 */
import { XMLParser } from 'fast-xml-parser'
import { isRecord } from './guards'

export type NoahKbExportActionBlock = {
  typeOfData: string
  description: string | null
  actionDate: string | null
  lastModifiedDate: string | null
  publicDataXml: string | null
  /** Set when fast-xml-parser inlines PublicData XML as a JSON tree. */
  publicDataParsed: Record<string, unknown> | null
}

export type NoahKbExportPatientBlock = {
  noahPatientGuid: string
  firstName: string | null
  lastName: string | null
  dateOfBirth: string | null
  actions: NoahKbExportActionBlock[]
}

export type ParsedNoahKbExport = {
  patients: NoahKbExportPatientBlock[]
  patientsEmpty: number
}

export class NoahKbExportParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoahKbExportParseError'
  }
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  trimValues: true,
  isArray: (_name, jpath) => {
    const path = typeof jpath === 'string' ? jpath : ''
    return (
      path.endsWith('Patient') ||
      path.endsWith('Action') ||
      path.endsWith('Actions.Action') ||
      path.endsWith('Patient.Patient')
    )
  },
})

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

function textField(record: Record<string, unknown>, key: string): string | null {
  const raw = record[key]
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

function parseActionBlock(raw: unknown): NoahKbExportActionBlock | null {
  if (!isRecord(raw)) return null
  const typeOfData = textField(raw, 'TypeOfData')
  if (typeOfData == null) return null

  let publicDataXml: string | null = null
  let publicDataParsed: Record<string, unknown> | null = null
  const publicData = raw.PublicData
  if (typeof publicData === 'string' && publicData.trim().length > 0) {
    publicDataXml = publicData.trim()
  } else if (isRecord(publicData)) {
    publicDataParsed = publicData
  }

  return {
    typeOfData,
    description: textField(raw, 'Description'),
    actionDate: textField(raw, 'ActionDate'),
    lastModifiedDate: textField(raw, 'LastModifiedDate'),
    publicDataXml,
    publicDataParsed,
  }
}

function parseInnerPatient(raw: unknown): NoahKbExportPatientBlock | null {
  if (!isRecord(raw)) return null
  const guid = textField(raw, 'NOAHPatientGUID')
  if (guid == null) return null

  const actionsContainer = raw.Actions
  const actionNodes = isRecord(actionsContainer)
    ? asArray(actionsContainer.Action)
    : asArray(raw.Action)

  const actions: NoahKbExportActionBlock[] = []
  for (const node of actionNodes) {
    const parsed = parseActionBlock(node)
    if (parsed != null) actions.push(parsed)
  }

  return {
    noahPatientGuid: guid,
    firstName: textField(raw, 'FirstName'),
    lastName: textField(raw, 'LastName'),
    dateOfBirth: textField(raw, 'DateofBirth'),
    actions,
  }
}

export function parseNoahKbExportXml(xmlText: string): ParsedNoahKbExport {
  const trimmed = xmlText.trim()
  if (trimmed.length === 0) {
    throw new NoahKbExportParseError('XML body is empty')
  }

  let parsed: unknown
  try {
    parsed = xmlParser.parse(trimmed)
  } catch (e) {
    throw new NoahKbExportParseError(
      e instanceof Error ? e.message : 'Failed to parse NOAH KB export XML',
    )
  }

  if (!isRecord(parsed)) {
    throw new NoahKbExportParseError('Root element is not an object')
  }

  const root =
    parsed.NOAH_Patients_Export ?? parsed.Noah_Patients_Export ?? parsed.Patients_Export ?? parsed

  const patientWrappers = asArray(isRecord(root) ? root.Patient : null)
  const patients: NoahKbExportPatientBlock[] = []
  let patientsEmpty = 0

  for (const wrapper of patientWrappers) {
    if (!isRecord(wrapper)) continue
    const innerPatients = asArray(wrapper.Patient)
    const blocks = innerPatients.length > 0 ? innerPatients : [wrapper]

    for (const block of blocks) {
      const patient = parseInnerPatient(block)
      if (patient == null) continue
      if (patient.actions.length === 0) {
        patientsEmpty++
        continue
      }
      patients.push(patient)
    }
  }

  if (patients.length === 0 && patientsEmpty === 0) {
    throw new NoahKbExportParseError('No pt:Patient blocks found in export')
  }

  return { patients, patientsEmpty }
}

const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/

function wallTimePartsFromLocalIso(value: string): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
} | null {
  const match = LOCAL_DATETIME_RE.exec(value.trim())
  if (match == null) return null
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = match
  return {
    year: Number(y),
    month: Number(mo),
    day: Number(d),
    hour: Number(h),
    minute: Number(mi),
    second: Number(s),
  }
}

function formatWallTimeInZone(
  instant: Date,
  timeZone: string,
): ReturnType<typeof wallTimePartsFromLocalIso> {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  const parts = Object.fromEntries(formatter.formatToParts(instant).map((p) => [p.type, p.value]))
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  }
}

function wallTimeToUtcMs(wall: NonNullable<ReturnType<typeof wallTimePartsFromLocalIso>>): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)
}

/** Convert Noah export local wall time (no offset) to UTC using an IANA timezone. */
export function localWallTimeToUtc(localIso: string, timeZone: string): Date | null {
  const desired = wallTimePartsFromLocalIso(localIso)
  if (desired == null) return null

  let utcGuess = wallTimeToUtcMs(desired)
  for (let i = 0; i < 4; i++) {
    const actual = formatWallTimeInZone(new Date(utcGuess), timeZone)
    if (actual == null) return null
    const diff = wallTimeToUtcMs(desired) - wallTimeToUtcMs(actual)
    if (diff === 0) return new Date(utcGuess)
    utcGuess += diff
  }

  const final = formatWallTimeInZone(new Date(utcGuess), timeZone)
  if (final == null) return null
  if (wallTimeToUtcMs(desired) !== wallTimeToUtcMs(final)) return null
  return new Date(utcGuess)
}

/** Parse export ActionDate — local wall time without Z; optional IANA timezone (fallback UTC). */
export function parseNoahKbExportActionDate(
  raw: string | null | undefined,
  practiceTimezone?: string | null,
): Date | null {
  if (raw == null || raw.trim().length === 0) return null
  const value = raw.trim()

  if (/[zZ]$/.test(value) || /[+-]\d{2}:\d{2}$/.test(value)) {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d
  }

  // Date-only
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T12:00:00.000Z`)
    return Number.isNaN(d.getTime()) ? null : d
  }

  const normalized = value.includes('T') ? value : `${value}T00:00:00`
  const tz = practiceTimezone?.trim() ?? ''
  if (tz.length > 0) {
    const zoned = localWallTimeToUtc(normalized, tz)
    if (zoned != null) return zoned
  }

  const asUtc = normalized.endsWith('Z') ? normalized : `${normalized}Z`
  const d = new Date(asUtc)
  return Number.isNaN(d.getTime()) ? null : d
}

/** UTC date-only string YYYY-MM-DD for demographics matching. */
export function utcDateOnlyString(value: string | Date | null | undefined): string | null {
  if (value == null) return null
  if (typeof value === 'string') {
    const datePart = value.trim().slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return datePart
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return null
    return d.toISOString().slice(0, 10)
  }
  if (Number.isNaN(value.getTime())) return null
  return value.toISOString().slice(0, 10)
}

export function normalizeDemographicsName(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}
