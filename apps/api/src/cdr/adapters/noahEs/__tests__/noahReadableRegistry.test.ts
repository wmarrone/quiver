import {
  NOAH_ES_CONTROL_PATIENT_MANAGEMENT,
  NOAH_ES_DATA_TYPE_LABELS,
  NOAH_ES_DATA_TYPES,
  NOAH_ES_PATIENT_FIELDS,
  NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL,
  noahEsDataTypeLabel,
  noahEsRequestedGrantOrder,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { buildNoahEsAppConnectionRequestBody } from '../../../../services/noahEs/buildNoahEsAppConnectionRequestBody'
import {
  NOAH_DATA_TYPE_DECISIONS,
  NOAH_PATIENT_FIELD_DECISIONS,
  noahPatientStoredKeys,
} from '../noahReadableRegistry'
import { NOAH_READABLE_FAMILIES } from '../noahReadableFamilies'
import { clinicianLabel } from '../noahRecordTreeLabels'

function countBy<T>(values: readonly T[], key: (value: T) => string): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const value of values) counts[key(value)] = (counts[key(value)] ?? 0) + 1
  return counts
}

describe('Noah readable registry', () => {
  it('has exactly one decision for every requested data type and nothing else', () => {
    const registered = Object.keys(NOAH_DATA_TYPE_DECISIONS).map(Number)
    expect([...registered].sort((a, b) => a - b)).toEqual([...NOAH_ES_DATA_TYPES])
    for (const code of NOAH_ES_DATA_TYPES) {
      expect(NOAH_DATA_TYPE_DECISIONS[code]).toBeDefined()
    }
    expect(registered).not.toContain(127)
    expect(registered).not.toContain(128)
  })

  it('has exactly one decision for every requested patient field and nothing else', () => {
    expect(Object.keys(NOAH_PATIENT_FIELD_DECISIONS)).toEqual([...NOAH_ES_PATIENT_FIELDS])
    expect(Object.keys(NOAH_PATIENT_FIELD_DECISIONS)).not.toContain('Unknown')
  })

  it('pins the data-type decision counts so a change shows in review', () => {
    const decisions = NOAH_ES_DATA_TYPES.map((code) => NOAH_DATA_TYPE_DECISIONS[code])
    expect(
      countBy(decisions, (decision) =>
        decision.kind === 'family' && decision.coverage === 'partial'
          ? `family, partial, pending ${decision.pending}`
          : decision.kind,
      ),
    ).toEqual({
      existing_surface: 3,
      'family, partial, pending Q-F5': 6,
      not_displayed: 50,
    })
    const families = NOAH_ES_DATA_TYPES.filter(
      (code) => NOAH_DATA_TYPE_DECISIONS[code].kind === 'family',
    )
    expect(families).toEqual([15, 16, 129, 130, 131, 132])
    const existing = NOAH_ES_DATA_TYPES.filter(
      (code) => NOAH_DATA_TYPE_DECISIONS[code].kind === 'existing_surface',
    )
    expect(existing).toEqual([1, 3, 4])
  })

  it('gives every family decision a descriptor with that id', () => {
    for (const code of NOAH_ES_DATA_TYPES) {
      const decision = NOAH_DATA_TYPE_DECISIONS[code]
      if (decision.kind !== 'family') continue
      expect(NOAH_READABLE_FAMILIES[decision.family]?.id).toBe(decision.family)
    }
  })

  it('registers a family element only when the record tree labels name it', () => {
    for (const descriptor of Object.values(NOAH_READABLE_FAMILIES)) {
      for (const root of descriptor?.roots ?? []) expect(clinicianLabel(root)).not.toBeNull()
      for (const section of descriptor?.sections ?? []) {
        const specs = section.kind === 'fields' ? section.fields : section.columns
        if (section.kind === 'table') expect(clinicianLabel(section.rowName)).not.toBeNull()
        for (const name of section.at) expect(clinicianLabel(name)).not.toBeNull()
        for (const spec of specs) expect(clinicianLabel(spec.names[0] ?? '')).not.toBeNull()
      }
    }
  })

  it('records every family so far as partial pending Q-F5, never as a full read', () => {
    for (const code of [15, 16, 129, 130, 131, 132] as const) {
      expect(NOAH_DATA_TYPE_DECISIONS[code]).toMatchObject({
        kind: 'family',
        coverage: 'partial',
        pending: 'Q-F5',
      })
    }
    const full = NOAH_ES_DATA_TYPES.filter((code) => {
      const decision = NOAH_DATA_TYPE_DECISIONS[code]
      return decision.kind === 'family' && decision.coverage === 'full'
    })
    expect(full).toEqual([])
  })

  it('names the open question behind every code that is not displayed', () => {
    for (const code of NOAH_ES_DATA_TYPES) {
      const decision = NOAH_DATA_TYPE_DECISIONS[code]
      if (decision.kind !== 'not_displayed') continue
      expect(['Q-F1', 'Q-F5', 'census']).toContain(decision.pending)
    }
    expect(NOAH_DATA_TYPE_DECISIONS[259]).toEqual({ kind: 'not_displayed', pending: 'Q-F1' })
    expect(NOAH_DATA_TYPE_DECISIONS[137]).toEqual({
      kind: 'not_displayed',
      pending: 'census',
      trim: 'T2',
    })
    expect(NOAH_DATA_TYPE_DECISIONS[303]).toEqual({ kind: 'not_displayed', pending: 'census' })
    for (const code of [300, 301, 302] as const) {
      expect(NOAH_DATA_TYPE_DECISIONS[code]).toEqual({
        kind: 'not_displayed',
        pending: 'Q-F1',
        trim: 'T3',
      })
    }
  })

  it('pins the patient-field decision counts', () => {
    const decisions = NOAH_ES_PATIENT_FIELDS.map((field) => NOAH_PATIENT_FIELD_DECISIONS[field])
    expect(
      countBy(decisions, (decision) =>
        decision.kind === 'shown' ? `shown_${decision.source}` : decision.kind,
      ),
    ).toEqual({
      shown_row: 11,
      shown_chart: 18,
      not_received: 1,
      trim_candidate: 1,
      excluded_q5: 2,
    })
  })

  it('excludes identity, never shows the creator account id, and records categories as not received', () => {
    expect(NOAH_PATIENT_FIELD_DECISIONS.Ssnumber).toEqual({ kind: 'excluded_q5' })
    expect(NOAH_PATIENT_FIELD_DECISIONS.Photo).toEqual({ kind: 'excluded_q5' })
    expect(NOAH_PATIENT_FIELD_DECISIONS.CreatorUserAccountId).toEqual({
      kind: 'trim_candidate',
      trim: 'T1',
    })
    expect(NOAH_PATIENT_FIELD_DECISIONS.PatientCategories.kind).toBe('not_received')
  })

  it('gives Gender, Active and the dates a value kind, and marks unconstrained strings as free text', () => {
    const kind = (field: keyof typeof NOAH_PATIENT_FIELD_DECISIONS) => {
      const decision = NOAH_PATIENT_FIELD_DECISIONS[field]
      return decision.kind === 'shown' ? decision.valueKind : null
    }
    expect(kind('Gender')).toBe('gender')
    expect(kind('Active')).toBe('boolean')
    expect(kind('BirthDate')).toBe('date')
    expect(kind('PatientDate')).toBe('datetime')
    expect(kind('Updated')).toBe('datetime')
    for (const field of ['Comment', 'Other1', 'Other2', 'Insurance1', 'Insurance2'] as const) {
      expect(kind(field)).toBe('free_text')
    }
  })

  it('maps each field to its camelCase and PascalCase stored keys', () => {
    expect(noahPatientStoredKeys('PatientNo')).toEqual(['patientNo', 'PatientNo'])
    expect(noahPatientStoredKeys('EmailAddress')).toEqual(['emailAddress', 'EmailAddress'])
    expect(noahPatientStoredKeys('Address3')).toEqual(['address3', 'Address3'])
  })

  it('reads one owner for type names, with the official HIMSA names', () => {
    expect(noahEsDataTypeLabel(3, null)).toBe('Real ear measurements, left ear')
    expect(noahEsDataTypeLabel(4, null)).toBe('Real ear measurements, right ear')
    expect(noahEsDataTypeLabel(15, null)).toBe('Admittance, left ear')
    expect(noahEsDataTypeLabel(16, null)).toBe('Admittance, right ear')
    expect(noahEsDataTypeLabel(129, null)).toBe('Hearing instrument selection, left ear')
    expect(noahEsDataTypeLabel(131, null)).toBe('Hearing instrument fitting, left ear')
    expect(noahEsDataTypeLabel(125, null)).toBe('Other measurements, left ear')
    expect(noahEsDataTypeLabel(126, null)).toBe('Other measurements, right ear')
    expect(noahEsDataTypeLabel(130, null)).toBe('Hearing instrument selection, right ear')
    expect(noahEsDataTypeLabel(132, null)).toBe('Hearing instrument fitting, right ear')
    expect(noahEsDataTypeLabel(133, null)).toBe('Remote control selection')
    expect(noahEsDataTypeLabel(136, null)).toBe('Other fitting, left ear')
    expect(noahEsDataTypeLabel(137, null)).toBe('Other fitting, right ear')
    expect(noahEsDataTypeLabel(257, null)).toBe('Other information')
    expect(noahEsDataTypeLabel(259, null)).toBe('Questionnaire information')
    expect(noahEsDataTypeLabel(261, null)).toBe('Earscan, left ear')
    expect(noahEsDataTypeLabel(262, null)).toBe('Earscan, right ear')
    for (const pair of [
      [5, 6],
      [7, 8],
      [9, 10],
      [11, 12],
      [13, 14],
      [17, 18],
      [19, 20],
      [21, 22],
      [23, 24],
      [25, 26],
      [27, 28],
      [29, 30],
      [125, 126],
      [136, 137],
      [261, 262],
    ] as const) {
      expect(noahEsDataTypeLabel(pair[0], null)).toMatch(/, left ear$/)
      expect(noahEsDataTypeLabel(pair[1], null)).toMatch(/, right ear$/)
    }
    expect(noahEsDataTypeLabel(264, null)).toBe('Cochlear sound processor selection, left')
    expect(noahEsDataTypeLabel(265, null)).toBe('Cochlear sound processor selection, right')
    expect(noahEsDataTypeLabel(266, null)).toBe('Cochlear sound processor programming, left')
    expect(noahEsDataTypeLabel(267, null)).toBe('Cochlear sound processor programming, right')
    for (const unnamed of [300, 301, 302]) {
      expect(NOAH_ES_DATA_TYPE_LABELS[unnamed]).toBeUndefined()
      expect(noahEsDataTypeLabel(unnamed, null)).toBe(`Data type ${unnamed}`)
    }
    const labeled = Object.keys(NOAH_ES_DATA_TYPE_LABELS).map(Number)
    for (const code of labeled) expect(NOAH_ES_DATA_TYPES).toContain(code)
  })
})

describe('Noah ES request values (trip wires, unchanged by QVR-214)', () => {
  it('posts 33 fields without Unknown, 59 codes without 127 or 128, Advanced, and DoNotRequest', () => {
    expect(NOAH_ES_PATIENT_FIELDS).toHaveLength(33)
    expect(NOAH_ES_PATIENT_FIELDS).not.toContain('Unknown')
    expect(NOAH_ES_DATA_TYPES).toHaveLength(59)
    expect(NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL).toBe('Advanced')
    expect(NOAH_ES_CONTROL_PATIENT_MANAGEMENT).toBe('DoNotRequest')
    const body = buildNoahEsAppConnectionRequestBody()
    expect(body.patientFields).toEqual([
      'PatientNo',
      'FirstName',
      'LastName',
      'MiddleName',
      'Gender',
      'BirthDate',
      'Salutation',
      'Title',
      'Address1',
      'Address2',
      'Address3',
      'Province',
      'Zip',
      'City',
      'Country',
      'HomePhone',
      'WorkPhone',
      'Ssnumber',
      'EmailAddress',
      'Insurance1',
      'Insurance2',
      'Referral',
      'Physician',
      'MobilePhone',
      'Other1',
      'Other2',
      'Active',
      'Comment',
      'Photo',
      'PatientCategories',
      'PatientDate',
      'CreatorUserAccountId',
      'Updated',
    ])
    expect(body.dataTypes).toEqual([
      1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26,
      27, 28, 29, 30, 125, 126, 129, 130, 131, 132, 133, 135, 136, 137, 256, 257, 258, 259, 260,
      261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 300, 301, 302, 303,
    ])
    expect(body.userAccountAccessLevel).toBe('Advanced')
    expect(body.controlPatientManagement).toBe('DoNotRequest')
    expect(noahEsRequestedGrantOrder()).toHaveLength(33 + 59 + 1)
  })
})
