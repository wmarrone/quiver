import { describe, expect, it } from 'vitest'
import { operationalAdmissionDeniesWrite } from '../mergedOrgAdmission'

describe('operationalAdmissionDeniesWrite', () => {
  it('denies a stakeholder path even when the access level is full and canAccessPhi is true', () => {
    expect(
      operationalAdmissionDeniesWrite(
        { accessLevel: 'full', canAccessPhi: true, stakeholderReadOnly: true },
        false,
      ),
    ).toBe(true)
    expect(
      operationalAdmissionDeniesWrite(
        { accessLevel: 'full', canAccessPhi: true, stakeholderReadOnly: false },
        false,
      ),
    ).toBe(false)
  })

  it('lets a support-service caller write a read-level node that is not stakeholder', () => {
    expect(
      operationalAdmissionDeniesWrite(
        { accessLevel: 'read', canAccessPhi: true, stakeholderReadOnly: false },
        true,
      ),
    ).toBe(false)
    expect(
      operationalAdmissionDeniesWrite(
        { accessLevel: 'read', canAccessPhi: false, stakeholderReadOnly: true },
        true,
      ),
    ).toBe(true)
  })
})
