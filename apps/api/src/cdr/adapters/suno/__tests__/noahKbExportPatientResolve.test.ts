import { describe, expect, it } from 'vitest'
import { CdrPatient } from '../../../../entities/CdrPatient'
import { NoahKbExportPatientResolver } from '../noahKbExportPatientResolve'

function patient(partial: Partial<CdrPatient> & { id: number }): CdrPatient {
  return Object.assign(new CdrPatient(), partial)
}

describe('NoahKbExportPatientResolver', () => {
  const resolver = new NoahKbExportPatientResolver([
    patient({
      id: 1,
      givenName: 'Jane',
      familyName: 'Example',
      dateOfBirth: '1980-05-15',
      noahPatientGuid: null,
    }),
    patient({
      id: 2,
      givenName: 'John',
      familyName: 'Other',
      dateOfBirth: '1975-01-20',
      noahPatientGuid: 'ffffffff-1111-2222-3333-444444444444',
    }),
  ])

  it('matches by existing noah_patient_guid', () => {
    const result = resolver.resolve({
      noahPatientGuid: 'ffffffff-1111-2222-3333-444444444444',
      firstName: 'John',
      lastName: 'Other',
      dateOfBirth: '1975-01-20',
    })
    expect(result.status).toBe('matched')
    if (result.status === 'matched') {
      expect(result.patient.id).toBe(2)
      expect(result.guidWritten).toBe(false)
    }
  })

  it('bootstraps via normalized name + DOB when GUID unset', () => {
    const result = resolver.resolve({
      noahPatientGuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      firstName: 'jane',
      lastName: 'EXAMPLE',
      dateOfBirth: '1980-05-15',
    })
    expect(result.status).toBe('matched')
    if (result.status === 'matched') {
      expect(result.patient.id).toBe(1)
      expect(result.guidWritten).toBe(true)
    }
  })

  it('skips when no demographics match', () => {
    const result = resolver.resolve({
      noahPatientGuid: '00000000-0000-0000-0000-000000000001',
      firstName: 'Nobody',
      lastName: 'Here',
      dateOfBirth: '1990-01-01',
    })
    expect(result.status).toBe('skipped_no_match')
  })

  it('skips export patients missing DOB', () => {
    const result = resolver.resolve({
      noahPatientGuid: '00000000-0000-0000-0000-000000000002',
      firstName: 'Jane',
      lastName: 'Example',
      dateOfBirth: null,
    })
    expect(result.status).toBe('skipped_no_dob')
  })

  it('requires calendar DOB — TypeORM timezone-shifted date strings do not match export', () => {
    const shifted = new NoahKbExportPatientResolver([
      patient({
        id: 3,
        givenName: 'Glenn',
        familyName: 'Cole',
        dateOfBirth: '1947-11-07',
        noahPatientGuid: null,
      }),
    ])
    expect(
      shifted.resolve({
        noahPatientGuid: '1d4ffe30-990a-4b4c-9a14-ce9f017d9aa8',
        firstName: 'Glenn',
        lastName: 'Cole',
        dateOfBirth: '1947-11-08',
      }).status,
    ).toBe('skipped_no_match')

    const correct = new NoahKbExportPatientResolver([
      patient({
        id: 3,
        givenName: 'Glenn',
        familyName: 'Cole',
        dateOfBirth: '1947-11-08',
        noahPatientGuid: null,
      }),
    ])
    expect(
      correct.resolve({
        noahPatientGuid: '1d4ffe30-990a-4b4c-9a14-ce9f017d9aa8',
        firstName: 'Glenn',
        lastName: 'Cole',
        dateOfBirth: '1947-11-08',
      }).status,
    ).toBe('matched')
  })
})
