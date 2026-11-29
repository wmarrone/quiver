import {
  NOAH_ES_PATIENT_FIELDS,
  NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS,
  noahPatientRecordFieldSchema,
  type NoahClinicalReviewPatient,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  NOAH_PATIENT_CHART_SELECT_SQL,
  NOAH_PATIENT_CHART_STORED_KEYS,
  buildNoahPatientRecord,
  noahPatientChartValue,
  readNoahPatientChartRow,
} from '../noahPatientRecordView'
import { NOAH_PATIENT_FIELD_DECISIONS } from '../noahReadableRegistry'

const MARKERS = {
  ssnumber: 'MARKER-NATIONAL-ID',
  photo: 'MARKER-PHOTO-BYTES',
  creatorUserAccountId: 'MARKER-CREATOR-ACCOUNT',
  patientId: 'MARKER-NOAH-PATIENT-ID',
  legacyPatientId: 'MARKER-LEGACY-PATIENT-ID',
  created: 'MARKER-CREATED-AT',
  creatorUserInfo: { name: 'MARKER-CREATOR-NAME', id: 'MARKER-CREATOR-INFO-ID' },
  identificationTag: 'MARKER-ID-TAG',
}

function row(overrides: Partial<NoahClinicalReviewPatient> = {}): NoahClinicalReviewPatient {
  return {
    slug: 'patslug',
    givenName: 'Testgiven',
    familyName: 'Testfamily',
    middleName: 'Testmiddle',
    displayFullName: null,
    dateOfBirth: '1970-01-02',
    email: 'test@example.test',
    phone: '5550100',
    addressLine1: 'Test line 1',
    addressLine2: null,
    city: 'Testcity',
    state: 'TS',
    country: 'Testland',
    postalCode: '00000',
    deactivatedAt: null,
    ...overrides,
  }
}

/** A whole synthetic chart as the public schema returns it, camelCase, with every extra key. */
function fullChart(): Record<string, unknown> {
  return {
    ...MARKERS,
    patientNo: 'TEST-PN-1',
    firstName: 'Testgiven',
    lastName: 'Testfamily',
    middleName: 'Testmiddle',
    gender: 'Female',
    birthDate: '1970-01-02T00:00:00',
    salutation: 'Test salutation',
    title: 'Test title',
    address1: 'Test line 1',
    address3: 'Test line 3',
    homePhone: '5550100',
    workPhone: '5550101',
    mobilePhone: '5550102',
    emailAddress: 'test@example.test',
    insurance1: 'Test insurance one',
    insurance2: 'Test insurance two',
    referral: 'Test referral',
    physician: 'Test physician',
    other1: 'Test other one',
    other2: 'Test other two',
    active: true,
    comment: 'Test comment',
    patientCategories: ['MARKER-CATEGORY-ID'],
    patientDate: '2020-03-04T05:06:07',
    updated: '2024-05-06T07:08:09',
  }
}

/** What MySQL returns for NOAH_PATIENT_CHART_SELECT_SQL: only the selected keys, absent ones as null. */
function selectFrom(chart: Record<string, unknown>) {
  const selected: Record<string, unknown> = {}
  for (const key of NOAH_PATIENT_CHART_STORED_KEYS) selected[key] = chart[key] ?? null
  return { refused: 0, omittedPaths: null, chart: JSON.stringify(selected) }
}

function valueOf(record: ReturnType<typeof buildNoahPatientRecord>, field: string) {
  return record.find((entry) => entry.field === field)?.value
}

describe('Noah patient record', () => {
  it('selects only registered stored keys, never identity, T1 or the extra chart keys', () => {
    for (const key of [...Object.keys(MARKERS), 'Ssnumber', 'Photo', 'CreatorUserAccountId']) {
      expect(NOAH_PATIENT_CHART_STORED_KEYS).not.toContain(key)
      expect(NOAH_PATIENT_CHART_SELECT_SQL).not.toContain(`'$.${key}'`)
    }
    for (const key of ['patientCategories', 'PatientCategories']) {
      expect(NOAH_PATIENT_CHART_STORED_KEYS).not.toContain(key)
    }
    expect(NOAH_PATIENT_CHART_STORED_KEYS).toHaveLength(18 * 2)
    expect(NOAH_PATIENT_CHART_SELECT_SQL).toContain(
      "'comment', JSON_EXTRACT(cap.raw_payload, '$.comment')",
    )
    expect(NOAH_PATIENT_CHART_SELECT_SQL).toContain(
      "'Comment', JSON_EXTRACT(cap.raw_payload, '$.Comment')",
    )
  })

  it('renders every shown field and the not-received field, and nothing else, from a full chart', () => {
    const record = buildNoahPatientRecord(row(), readNoahPatientChartRow(selectFrom(fullChart())))
    const expected = NOAH_ES_PATIENT_FIELDS.filter((field) => {
      const kind = NOAH_PATIENT_FIELD_DECISIONS[field].kind
      return kind === 'shown' || kind === 'not_received'
    })
    expect(record.map((entry) => entry.field)).toEqual(expected)
    expect(record).toHaveLength(30)
    for (const entry of record) expect(noahPatientRecordFieldSchema.parse(entry)).toEqual(entry)
    const text = JSON.stringify(record)
    for (const marker of JSON.stringify(MARKERS).match(/MARKER-[A-Z-]+/g) ?? []) {
      expect(text).not.toContain(marker)
    }
    expect(text).not.toContain('MARKER-CATEGORY-ID')
    expect(valueOf(record, 'MiddleName')).toEqual({ kind: 'text', text: 'Testmiddle' })
    expect(valueOf(record, 'PatientNo')).toEqual({ kind: 'text', text: 'TEST-PN-1' })
    expect(valueOf(record, 'MobilePhone')).toEqual({ kind: 'text', text: '5550102' })
    expect(valueOf(record, 'Gender')).toEqual({ kind: 'enum', text: 'Female' })
    expect(valueOf(record, 'Active')).toEqual({ kind: 'boolean', value: true })
    expect(valueOf(record, 'BirthDate')).toEqual({ kind: 'date', date: '1970-01-02' })
    expect(valueOf(record, 'PatientDate')).toEqual({
      kind: 'datetime',
      at: '2020-03-04T05:06:07.000Z',
    })
    expect(valueOf(record, 'PatientCategories')).toEqual({
      kind: 'not_displayed',
      reason: 'not_received',
    })
    expect(valueOf(record, 'Address2')).toEqual({ kind: 'not_recorded' })
  })

  it('reads a PascalCase chart the same as a camelCase one', () => {
    const camel = fullChart()
    const pascal: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(camel)) {
      pascal[key.charAt(0).toUpperCase() + key.slice(1)] = value
    }
    const fromCamel = buildNoahPatientRecord(row(), readNoahPatientChartRow(selectFrom(camel)))
    const fromPascal = buildNoahPatientRecord(row(), readNoahPatientChartRow(selectFrom(pascal)))
    expect(fromPascal).toEqual(fromCamel)
    expect(valueOf(fromPascal, 'WorkPhone')).toEqual({ kind: 'text', text: '5550101' })
  })

  it('accepts the JSON object as parsed JSON as well as text', () => {
    const selected = selectFrom(fullChart())
    const parsed = { ...selected, chart: JSON.parse(selected.chart) as unknown }
    expect(buildNoahPatientRecord(row(), readNoahPatientChartRow(parsed))).toEqual(
      buildNoahPatientRecord(row(), readNoahPatientChartRow(selected)),
    )
  })

  it('maps Gender strings and the legacy codes, and does not display anything else', () => {
    expect(noahPatientChartValue('gender', 'Male')).toEqual({ kind: 'enum', text: 'Male' })
    expect(noahPatientChartValue('gender', 'Unknown')).toEqual({ kind: 'enum', text: 'Unknown' })
    expect(noahPatientChartValue('gender', 0)).toEqual({ kind: 'enum', text: 'Unknown' })
    expect(noahPatientChartValue('gender', 1)).toEqual({ kind: 'enum', text: 'Male' })
    expect(noahPatientChartValue('gender', '2')).toEqual({ kind: 'enum', text: 'Female' })
    for (const other of [3, 'male', 'X', true, { code: 1 }]) {
      expect(noahPatientChartValue('gender', other)).toEqual({
        kind: 'not_displayed',
        reason: 'unsupported_shape',
      })
    }
  })

  it('reads booleans, dates and timestamps, and does not display other shapes', () => {
    expect(noahPatientChartValue('boolean', false)).toEqual({ kind: 'boolean', value: false })
    expect(noahPatientChartValue('boolean', 'TRUE')).toEqual({ kind: 'boolean', value: true })
    expect(noahPatientChartValue('boolean', 1).kind).toBe('not_displayed')
    expect(noahPatientChartValue('date', '2001-02-03')).toEqual({
      kind: 'date',
      date: '2001-02-03',
    })
    expect(noahPatientChartValue('date', 'not a date').kind).toBe('not_displayed')
    expect(noahPatientChartValue('datetime', '2001-02-03T04:05:06Z')).toEqual({
      kind: 'datetime',
      at: '2001-02-03T04:05:06.000Z',
    })
    expect(noahPatientChartValue('datetime', 'soon').kind).toBe('not_displayed')
    expect(noahPatientChartValue('text', ['a', 'b']).kind).toBe('not_displayed')
    expect(noahPatientChartValue('text', { nested: 'x' }).kind).toBe('not_displayed')
    expect(noahPatientChartValue('text', '   ')).toEqual({ kind: 'not_recorded' })
    expect(noahPatientChartValue('text', null)).toEqual({ kind: 'not_recorded' })
  })

  it('does not display long plain text, and shortens long free text', () => {
    expect(noahPatientChartValue('text', 'x'.repeat(300))).toEqual({
      kind: 'not_displayed',
      reason: 'too_long',
    })
    const shortened = noahPatientChartValue('free_text', 'y'.repeat(5000))
    expect(shortened).toEqual({
      kind: 'text',
      text: 'y'.repeat(NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS),
      shortened: true,
    })
  })

  it('shows a capped key as too long, not as not recorded', () => {
    const selected = selectFrom({ ...fullChart(), comment: null })
    const record = buildNoahPatientRecord(
      row(),
      readNoahPatientChartRow({ ...selected, omittedPaths: '["comment","photo"]' }),
    )
    expect(valueOf(record, 'Comment')).toEqual({ kind: 'not_displayed', reason: 'too_long' })
    expect(JSON.stringify(record)).not.toContain('photo')
  })

  it('shows every chart field as chart not kept when the chart was refused, and keeps the row fields', () => {
    for (const refused of [
      readNoahPatientChartRow({ refused: 1, omittedPaths: null, chart: null }),
      readNoahPatientChartRow(undefined),
    ]) {
      const record = buildNoahPatientRecord(row(), refused)
      expect(valueOf(record, 'FirstName')).toEqual({ kind: 'text', text: 'Testgiven' })
      for (const field of ['PatientNo', 'Gender', 'Comment', 'Updated']) {
        expect(valueOf(record, field)).toEqual({ kind: 'not_displayed', reason: 'chart_not_kept' })
      }
    }
  })

  it('rejects identity fields and the creator account id at the schema', () => {
    for (const field of ['Ssnumber', 'Photo', 'CreatorUserAccountId', 'patientId']) {
      expect(
        noahPatientRecordFieldSchema.safeParse({
          field,
          label: 'x',
          value: { kind: 'not_recorded' },
        }).success,
      ).toBe(false)
    }
  })
})
