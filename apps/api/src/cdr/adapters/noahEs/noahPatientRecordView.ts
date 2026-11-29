import {
  NOAH_ES_PATIENT_FIELDS,
  NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS,
  NOAH_PATIENT_RECORD_TEXT_MAX_CHARS,
  type NoahClinicalReviewPatient,
  type NoahEsPatientField,
  type NoahPatientRecordField,
  type NoahPatientRecordValue,
} from '@quiver/types'
import { parseNoahEsTimestamp } from './noahEsActionProject'
import {
  NOAH_PATIENT_FIELD_DECISIONS,
  noahPatientStoredKeys,
  type NoahPatientValueKind,
} from './noahReadableRegistry'

/** Chart-sourced fields, in catalog order. Only their stored keys are ever selected. */
export const NOAH_PATIENT_CHART_FIELDS: readonly NoahEsPatientField[] =
  NOAH_ES_PATIENT_FIELDS.filter((field) => {
    const decision = NOAH_PATIENT_FIELD_DECISIONS[field]
    return decision.kind === 'shown' && decision.source === 'chart'
  })

/** Every stored key the patient record may read, camelCase then PascalCase per field. */
export const NOAH_PATIENT_CHART_STORED_KEYS: readonly string[] = NOAH_PATIENT_CHART_FIELDS.flatMap(
  (field) => noahPatientStoredKeys(field),
)

/**
 * One JSON object holding only the registered keys of the stored chart. Any
 * other key (identity, the creator account id, the Noah patient identifier,
 * created, creator user info, or a key added later) is never read.
 * Database column names, query alias `cap`.
 */
export const NOAH_PATIENT_CHART_SELECT_SQL = `JSON_OBJECT(${NOAH_PATIENT_CHART_STORED_KEYS.map(
  (key) => `'${key}', JSON_EXTRACT(cap.raw_payload, '$.${key}')`,
).join(', ')})`

export type NoahPatientChartRead =
  | { kind: 'kept'; values: Readonly<Record<string, unknown>>; omittedKeys: readonly string[] }
  | { kind: 'not_kept' }

const GENDER_BY_CODE: Readonly<Record<string, 'Male' | 'Female' | 'Unknown'>> = {
  '0': 'Unknown',
  '1': 'Male',
  '2': 'Female',
}

const unsupported: NoahPatientRecordValue = { kind: 'not_displayed', reason: 'unsupported_shape' }

function textValue(value: unknown, freeText: boolean): NoahPatientRecordValue {
  if (typeof value !== 'string') return unsupported
  const text = value.trim()
  if (text.length === 0) return { kind: 'not_recorded' }
  if (!freeText) {
    return text.length > NOAH_PATIENT_RECORD_TEXT_MAX_CHARS
      ? { kind: 'not_displayed', reason: 'too_long' }
      : { kind: 'text', text }
  }
  if (text.length <= NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS) return { kind: 'text', text }
  return {
    kind: 'text',
    text: text.slice(0, NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS),
    shortened: true,
  }
}

function dateValue(value: unknown): NoahPatientRecordValue {
  if (typeof value !== 'string') return unsupported
  const date = value.trim().slice(0, 10)
  if (date.length === 0) return { kind: 'not_recorded' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    return unsupported
  }
  return { kind: 'date', date }
}

function datetimeValue(value: unknown): NoahPatientRecordValue {
  if (typeof value !== 'string') return unsupported
  if (value.trim().length === 0) return { kind: 'not_recorded' }
  const parsed = parseNoahEsTimestamp(value)
  return parsed == null ? unsupported : { kind: 'datetime', at: parsed.toISOString() }
}

function booleanValue(value: unknown): NoahPatientRecordValue {
  if (typeof value === 'boolean') return { kind: 'boolean', value }
  if (typeof value === 'string') {
    const word = value.trim().toLowerCase()
    if (word === 'true') return { kind: 'boolean', value: true }
    if (word === 'false') return { kind: 'boolean', value: false }
  }
  return unsupported
}

/** Flo's map: the three GenderType strings, or the legacy codes 0 Unknown, 1 Male, 2 Female. */
function genderValue(value: unknown): NoahPatientRecordValue {
  if (typeof value === 'string') {
    const text = value.trim()
    if (text === 'Male' || text === 'Female' || text === 'Unknown') return { kind: 'enum', text }
    const coded = GENDER_BY_CODE[text]
    return coded != null ? { kind: 'enum', text: coded } : unsupported
  }
  if (typeof value === 'number') {
    const coded = GENDER_BY_CODE[String(value)]
    return coded != null ? { kind: 'enum', text: coded } : unsupported
  }
  return unsupported
}

export function noahPatientChartValue(
  valueKind: NoahPatientValueKind,
  value: unknown,
): NoahPatientRecordValue {
  if (value == null) return { kind: 'not_recorded' }
  switch (valueKind) {
    case 'text':
      return textValue(value, false)
    case 'free_text':
      return textValue(value, true)
    case 'date':
      return dateValue(value)
    case 'datetime':
      return datetimeValue(value)
    case 'boolean':
      return booleanValue(value)
    case 'gender':
      return genderValue(value)
  }
}

function chartValue(
  field: NoahEsPatientField,
  valueKind: NoahPatientValueKind,
  chart: NoahPatientChartRead,
): NoahPatientRecordValue {
  if (chart.kind === 'not_kept') return { kind: 'not_displayed', reason: 'chart_not_kept' }
  const keys = noahPatientStoredKeys(field)
  if (keys.some((key) => chart.omittedKeys.includes(key))) {
    return { kind: 'not_displayed', reason: 'too_long' }
  }
  const present = keys.find((key) => chart.values[key] != null)
  return noahPatientChartValue(valueKind, present == null ? null : chart.values[present])
}

/**
 * The Noah patient record: every shown field and the not-received field, in
 * catalog order. Identity fields and the creator account id have no entry.
 */
export function buildNoahPatientRecord(
  patient: NoahClinicalReviewPatient,
  chart: NoahPatientChartRead,
): NoahPatientRecordField[] {
  const record: NoahPatientRecordField[] = []
  for (const field of NOAH_ES_PATIENT_FIELDS) {
    const decision = NOAH_PATIENT_FIELD_DECISIONS[field]
    if (decision.kind === 'excluded_q5' || decision.kind === 'trim_candidate') continue
    const recordField = field as NoahPatientRecordField['field']
    if (decision.kind === 'not_received') {
      record.push({
        field: recordField,
        label: decision.label,
        value: { kind: 'not_displayed', reason: 'not_received' },
      })
      continue
    }
    const value =
      decision.source === 'row'
        ? noahPatientChartValue(decision.valueKind, patient[decision.column])
        : chartValue(field, decision.valueKind, chart)
    record.push({ field: recordField, label: decision.label, value })
  }
  return record
}

/** The raw row from the key-restricted select. MySQL may return the JSON object as text. */
export function readNoahPatientChartRow(
  row: { refused?: unknown; omittedPaths?: unknown; chart?: unknown } | undefined,
): NoahPatientChartRead {
  if (row == null) return { kind: 'not_kept' }
  if (row.refused === 1 || row.refused === '1' || row.refused === true) return { kind: 'not_kept' }
  const values = parseJson(row.chart)
  if (values == null || typeof values !== 'object' || Array.isArray(values)) {
    return { kind: 'not_kept' }
  }
  const omitted = parseJson(row.omittedPaths)
  const omittedKeys = Array.isArray(omitted)
    ? omitted.filter(
        (key): key is string =>
          typeof key === 'string' && NOAH_PATIENT_CHART_STORED_KEYS.includes(key),
      )
    : []
  return { kind: 'kept', values: values as Record<string, unknown>, omittedKeys }
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}
