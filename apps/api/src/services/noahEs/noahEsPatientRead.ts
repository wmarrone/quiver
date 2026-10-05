const PATIENT_GUID = /^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/

export type NoahEsPatientListRead =
  | { kind: 'empty' }
  | { kind: 'unrecognized' }
  | { kind: 'unreadable' }
  | { kind: 'patient'; patientId: string }

/** A JSON array, or an object whose `items` array is the page. Anything else is unrecognized. */
export function readNoahEsPatientList(body: unknown): NoahEsPatientListRead {
  const rows = patientRows(body)
  if (rows == null) {
    return { kind: 'unrecognized' }
  }
  if (rows.length === 0) {
    return { kind: 'empty' }
  }
  for (const row of rows) {
    const patientId = readNoahEsPatientGuid(row)
    if (patientId != null) {
      return { kind: 'patient', patientId }
    }
  }
  return { kind: 'unreadable' }
}

/** True when the chart body is the same patient. Nested wrappers do not count. */
export function patientDetailMatches(body: unknown, patientId: string): boolean {
  return readNoahEsPatientGuid(body) === patientId.toLowerCase()
}

function patientRows(body: unknown): unknown[] | null {
  if (Array.isArray(body)) {
    return body
  }
  if (body == null || typeof body !== 'object') {
    return null
  }
  const record = body as Record<string, unknown>
  if (Array.isArray(record.items)) {
    return record.items
  }
  if (Array.isArray(record.Items)) {
    return record.Items
  }
  return null
}

export function readNoahEsPatientGuid(row: unknown): string | null {
  if (row == null || typeof row !== 'object' || Array.isArray(row)) {
    return null
  }
  const record = row as Record<string, unknown>
  for (const key of ['patientId', 'PatientId', 'id', 'Id']) {
    const value = record[key]
    if (typeof value === 'string' && PATIENT_GUID.test(value)) {
      return value.toLowerCase()
    }
  }
  return null
}
