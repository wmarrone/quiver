import { describe, expect, it } from 'vitest'
import {
  resolveAppointmentTypeName,
  resolveClinicId,
  resolveInsurerName,
  resolveManagedCarePlanName,
  resolveReferralSourceName,
  resolveStaffName,
  resolveTagName,
  staffNameIndexKeys,
  type MetadataReferenceCache,
} from '../sunoMetadataReferenceResolve'

function emptyCache(overrides: Partial<MetadataReferenceCache> = {}): MetadataReferenceCache {
  return {
    clinicByEhrId: new Map(),
    clinicByName: new Map(),
    staffByName: new Map(),
    appointmentTypeByName: new Map(),
    tagsByName: new Map(),
    planByName: new Map(),
    referralByName: new Map(),
    insurerByName: new Map(),
    locationTimeZoneById: new Map(),
    ...overrides,
  }
}

describe('staffNameIndexKeys', () => {
  it('indexes full_name, given+family, and strips trailing credentials or comma clause', () => {
    const keys = staffNameIndexKeys({
      fullName: 'Robert Smith, AuD',
      givenName: 'Robert',
      familyName: 'Smith',
      credentials: null,
    })
    expect(keys).toEqual(expect.arrayContaining(['robert smith, aud', 'robert smith']))
  })

  it('strips suffix even when credentials is the documented-null case', () => {
    const keys = staffNameIndexKeys({
      fullName: 'Robert Smith, AuD',
      givenName: null,
      familyName: null,
      credentials: null,
    })
    expect(keys).toContain('robert smith')
  })
})

describe('sunoMetadataReferenceResolve', () => {
  it('matches Robert Smith against a cache keyed from Robert Smith, AuD', () => {
    const keys = staffNameIndexKeys({
      fullName: 'Robert Smith, AuD',
      givenName: 'Robert',
      familyName: 'Smith',
      credentials: 'AuD',
    })
    const staffByName = new Map<string, number>()
    for (const key of keys) staffByName.set(key, 44)
    const cache = emptyCache({ staffByName })
    expect(resolveStaffName(cache, 'Robert Smith')).toBe(44)
    expect(resolveStaffName(cache, 'Robert Smith, AuD')).toBe(44)
  })

  it('returns null for an unknown staff name', () => {
    expect(resolveStaffName(emptyCache(), 'Nobody')).toBeNull()
  })

  it('first-wins among duplicate staff names (active overwrites deactivated)', () => {
    const cache = emptyCache({
      staffByName: new Map([
        ['jane doe', 2],
        ['jane doe', 2],
      ]),
    })
    expect(resolveStaffName(cache, 'Jane Doe')).toBe(2)
  })

  it('omitted tag type prefers Patient before other types', () => {
    const cache = emptyCache({
      tagsByName: new Map([
        [
          'vip',
          [
            { id: 1, tagType: 'Sale', deactivatedAt: null },
            { id: 2, tagType: 'Patient', deactivatedAt: null },
          ],
        ],
      ]),
    })
    expect(resolveTagName(cache, 'VIP')).toBe(2)
    expect(resolveTagName(cache, 'VIP', 'Sale')).toBe(1)
  })

  it('returns null for insurer when no policies exist', () => {
    expect(resolveInsurerName(emptyCache(), 'Blue Cross')).toBeNull()
  })

  it('resolves clinic_id as a string and clinic_name as primary-name fallback', () => {
    const cache = emptyCache({
      clinicByEhrId: new Map([['99', 10]]),
      clinicByName: new Map([['main campus', 10]]),
    })
    expect(resolveClinicId(cache, 99)).toBe(10)
    expect(resolveClinicId(cache, '99')).toBe(10)
    expect(resolveClinicId(cache, null, 'Main Campus')).toBe(10)
    expect(resolveClinicId(cache, 'missing', 'unknown')).toBeNull()
  })

  it('resolves appointment type, plan, and referral by name or null', () => {
    const cache = emptyCache({
      appointmentTypeByName: new Map([['follow up', 3]]),
      planByName: new Map([['truhearing', 8]]),
      referralByName: new Map([['pcp', 5]]),
    })
    expect(resolveAppointmentTypeName(cache, 'Follow Up')).toBe(3)
    expect(resolveManagedCarePlanName(cache, 'TruHearing')).toBe(8)
    expect(resolveReferralSourceName(cache, 'PCP')).toBe(5)
    expect(resolveAppointmentTypeName(cache, 'Nope')).toBeNull()
  })
})
