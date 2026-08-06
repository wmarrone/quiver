import { describe, expect, it } from 'vitest'
import { patientSummaryRef } from '../cdrInvoiceSerialize'
import type { CdrPatient } from '../../entities/CdrPatient'

describe('patientSummaryRef', () => {
  const patient = {
    slug: 'pat_abc',
    displayFullName: 'Jane Doe',
    givenName: 'Jane',
    familyName: 'Doe',
    ehrId: 'ehr-1',
  } as CdrPatient

  it('returns demographics when canPhi is true', () => {
    expect(patientSummaryRef(patient, true)).toEqual({
      slug: 'pat_abc',
      displayFullName: 'Jane Doe',
      givenName: 'Jane',
      familyName: 'Doe',
      ehrId: 'ehr-1',
    })
  })

  it('redacts demographics when canPhi is false', () => {
    expect(patientSummaryRef(patient, false)).toEqual({
      slug: 'pat_abc',
      displayFullName: null,
      givenName: null,
      familyName: null,
      ehrId: null,
    })
  })
})
