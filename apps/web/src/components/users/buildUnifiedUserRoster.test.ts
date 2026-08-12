import { describe, expect, it } from 'vitest'
import type { CdrEhrUserResponse, UserResponse } from '@quiver/types'
import {
  buildUnifiedUserRoster,
  filterUnifiedRosterRows,
} from '@/components/users/buildUnifiedUserRoster'

const quiverAlice: UserResponse = {
  id: 1,
  slug: 'u1',
  email: 'alice@clinic.example',
  firstName: 'Alice',
  lastName: 'Admin',
  orgId: 1,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  provisioningStatus: 'active',
  ehrUserSlug: 'e1',
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  locationIds: [],
  nonclinicalScope: 'none',
  operatingUnitSlugs: [],
}

const ehrAlice: CdrEhrUserResponse = {
  id: 10,
  slug: 'e1',
  givenName: 'Alice',
  familyName: 'Audiologist',
  fullName: 'Alice Audiologist',
  email: 'alice@clinic.example',
  title: 'Audiologist',
  roleCode: 'provider',
  isProvider: true,
  isProviderOverridden: false,
  deactivatedAt: null,
  ehrUpdatedAt: '2025-01-02T00:00:00.000Z',
}

const ehrBob: CdrEhrUserResponse = {
  id: 11,
  slug: 'e2',
  givenName: 'Bob',
  familyName: 'Staff',
  fullName: 'Bob Staff',
  email: 'bob@clinic.example',
  title: null,
  roleCode: 'staff',
  isProvider: false,
  isProviderOverridden: false,
  deactivatedAt: null,
  ehrUpdatedAt: null,
}

const ehrNoEmail: CdrEhrUserResponse = {
  id: 12,
  slug: 'e3',
  givenName: 'No',
  familyName: 'Email',
  fullName: 'No Email',
  email: null,
  title: null,
  roleCode: null,
  isProvider: false,
  isProviderOverridden: false,
  deactivatedAt: null,
  ehrUpdatedAt: null,
}

describe('buildUnifiedUserRoster', () => {
  it('links Quiver and EHR users by normalized email', () => {
    const rows = buildUnifiedUserRoster([quiverAlice], [ehrAlice, ehrBob])
    const linked = rows.find((r) => r.kind === 'linked')
    expect(linked?.quiverUser?.id).toBe(1)
    expect(linked?.ehrUser?.id).toBe(10)
    expect(rows.filter((r) => r.kind === 'ehr_only')).toHaveLength(1)
    expect(rows.filter((r) => r.kind === 'linked')).toHaveLength(1)
  })

  it('includes EHR-only rows without email', () => {
    const rows = buildUnifiedUserRoster([], [ehrNoEmail])
    expect(rows).toHaveLength(1)
    expect(rows[0]?.kind).toBe('ehr_only')
    expect(rows[0]?.email).toBeNull()
  })

  it('prefers explicit ehrUserSlug over email when linking', () => {
    const emaillessImported: UserResponse = {
      ...quiverAlice,
      id: 99,
      slug: 'u99',
      email: null,
      firstName: 'No',
      lastName: 'Email',
      provisioningStatus: 'ehr_imported',
      ehrUserSlug: 'e3',
    }
    const rows = buildUnifiedUserRoster([emaillessImported], [ehrNoEmail, ehrBob])
    const linked = rows.find((r) => r.quiverUser?.id === 99)
    expect(linked?.kind).toBe('linked')
    expect(linked?.ehrUser?.slug).toBe('e3')
    expect(rows.filter((r) => r.kind === 'ehr_only' && r.ehrUser?.slug === 'e3')).toHaveLength(0)
  })
})

describe('filterUnifiedRosterRows', () => {
  const rows = buildUnifiedUserRoster([quiverAlice], [ehrAlice, ehrBob, ehrNoEmail])

  it('filters by source kind', () => {
    expect(filterUnifiedRosterRows(rows, { source: 'linked' })).toHaveLength(1)
    expect(filterUnifiedRosterRows(rows, { source: 'ehr_only' })).toHaveLength(2)
  })

  it('filters by search on name and email', () => {
    expect(filterUnifiedRosterRows(rows, { search: 'bob' })).toHaveLength(1)
    expect(filterUnifiedRosterRows(rows, { search: 'alice@' })).toHaveLength(1)
  })
})
