import { describe, expect, it } from 'vitest'
import { operationalAdmissionDeniesWrite, stakeholderReadOnly } from '../mergedOrgAdmission'

describe('stakeholderReadOnly', () => {
  it('uses the stakeholder flag and ignores the PHI bit', () => {
    const stakeholderTree = { stakeholderOnly: true, canAccessPhi: true }
    const openTree = { stakeholderOnly: false, canAccessPhi: false }
    const stakeholderGrant = { stakeholderOnly: true, canAccessPhi: true }
    const openGrant = { stakeholderOnly: false, canAccessPhi: false }
    expect(stakeholderReadOnly(openGrant, stakeholderTree)).toBe(true)
    expect(stakeholderReadOnly(stakeholderGrant, openTree)).toBe(false)
    expect(stakeholderReadOnly(stakeholderGrant, null)).toBe(true)
    expect(stakeholderReadOnly(openGrant, null)).toBe(false)
  })

  it('treats a node or grant that omits the flag as read-only', () => {
    const omittedTree = { canAccessPhi: false } as unknown as { stakeholderOnly: boolean }
    const omittedGrant = { canAccessPhi: true } as unknown as { stakeholderOnly: boolean }
    expect(stakeholderReadOnly({ stakeholderOnly: false }, omittedTree)).toBe(true)
    expect(stakeholderReadOnly(omittedGrant, null)).toBe(true)
    expect(stakeholderReadOnly(null, null)).toBe(false)
  })
})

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
