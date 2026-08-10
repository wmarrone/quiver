import { describe, expect, it } from 'vitest'
import type { LocationImportRow } from '@quiver/types'
import {
  findLocationDuplicateCandidates,
  normalizeLocationImportRow,
  patchPayloadFromNormalized,
  type NormalizedLocationImport,
} from '../locationImportService'

function baseRow(over: Partial<LocationImportRow> = {}): LocationImportRow {
  return {
    name: 'Main Street Clinic',
    type: 'physical',
    ...over,
  }
}

describe('normalizeLocationImportRow', () => {
  it('normalizes phone, state, postal, website, taxId, email and tracks changedFields', () => {
    const { normalized, changedFields, issues } = normalizeLocationImportRow(
      baseRow({
        name: 'Main   Street   Clinic',
        state: 'Ohio',
        postalCode: '432151234',
        phone: '(614) 555-1234 x203',
        website: 'Example.COM/Path',
        taxId: '12-3456789',
        email: 'Desk@Clinic.Example',
      }),
    )
    expect(issues).toEqual([])
    expect(normalized).not.toBeNull()
    expect(normalized!.name).toBe('Main Street Clinic')
    expect(normalized!.state).toBe('OH')
    expect(normalized!.postalCode).toBe('43215-1234')
    expect(normalized!.phone).toBe('+16145551234')
    expect(normalized!.phoneExt).toBe('203')
    expect(normalized!.website).toBe('https://example.com/Path')
    expect(normalized!.taxId).toBe('123456789')
    expect(normalized!.email).toBe('desk@clinic.example')
    expect(normalized!.country).toBe('US')

    const byField = Object.fromEntries(changedFields.map((c) => [c.field, c]))
    expect(byField.name?.normalized).toBe('Main Street Clinic')
    expect(byField.state?.normalized).toBe('OH')
    expect(byField.postalCode?.normalized).toBe('43215-1234')
    expect(byField.phone?.normalized).toBe('+16145551234')
    expect(byField.phoneExt?.normalized).toBe('203')
    expect(byField.email?.normalized).toBe('desk@clinic.example')
  })

  it('keeps explicit phoneExt over inline extension', () => {
    const { normalized, issues } = normalizeLocationImportRow(
      baseRow({
        phone: '(614) 555-1234 x203',
        phoneExt: '99',
      }),
    )
    expect(issues).toEqual([])
    expect(normalized!.phone).toBe('+16145551234')
    expect(normalized!.phoneExt).toBe('99')
  })

  it('rejects invalid US state and bad email', () => {
    const { normalized, issues } = normalizeLocationImportRow(
      baseRow({
        state: 'ZZ',
        email: 'not-an-email',
        openedOn: '08/07/2026',
      }),
    )
    expect(normalized).toBeNull()
    expect(issues.map((i) => i.field).sort()).toEqual(['email', 'openedOn', 'state'])
  })

  it('allows free-text state when country is not US', () => {
    const { normalized, issues } = normalizeLocationImportRow(
      baseRow({
        country: 'ca',
        state: 'Ontario',
        postalCode: 'M5V 2T6',
      }),
    )
    expect(issues).toEqual([])
    expect(normalized!.country).toBe('CA')
    expect(normalized!.state).toBe('Ontario')
    expect(normalized!.postalCode).toBe('M5V 2T6')
  })
})

describe('findLocationDuplicateCandidates', () => {
  const existing = [
    {
      id: 1,
      slug: 'loc_a',
      name: 'Main Street Clinic',
      internalCode: 'L1',
      addressLine1: '100 Main St',
      postalCode: '43215',
    },
    {
      id: 2,
      slug: 'loc_b',
      name: 'East Side',
      internalCode: null,
      addressLine1: '100 Main St',
      postalCode: '43215',
    },
  ]

  function norm(over: Partial<NormalizedLocationImport>): NormalizedLocationImport {
    return {
      name: 'Other',
      type: 'physical',
      addressLine1: null,
      addressLine2: null,
      city: null,
      state: null,
      postalCode: null,
      country: 'US',
      phone: null,
      phoneExt: null,
      phoneType: null,
      email: null,
      fax: null,
      website: null,
      taxId: null,
      openedOn: null,
      clinicType: null,
      squareFootage: null,
      treatmentRoomCount: null,
      internalCode: null,
      timeZone: null,
      tenure: null,
      hasMortgage: null,
      occupiedSince: null,
      operatingSchedule: null,
      operationalStatus: null,
      acquiredDate: null,
      practice: null,
      countryProvided: false,
      ...over,
    }
  }

  it('matches on internalCode only when present', () => {
    const c = findLocationDuplicateCandidates(
      norm({ name: 'Unrelated', internalCode: 'L1', addressLine1: '100 Main St', postalCode: '43215' }),
      existing,
    )
    expect(c).toEqual([{ slug: 'loc_a', name: 'Main Street Clinic', reason: 'internalCode' }])
  })

  it('matches name (case-insensitive) and address+postal when no internalCode', () => {
    const c = findLocationDuplicateCandidates(
      norm({
        name: 'main street clinic',
        addressLine1: '100 Main St',
        postalCode: '43215',
      }),
      existing,
    )
    expect(c).toHaveLength(2)
    expect(c.find((x) => x.slug === 'loc_a')?.reason).toBe('name')
    expect(c.find((x) => x.slug === 'loc_b')?.reason).toBe('address')
  })

  it('returns empty when nothing matches', () => {
    expect(
      findLocationDuplicateCandidates(norm({ name: 'Brand New Clinic', internalCode: 'L99' }), existing),
    ).toEqual([])
  })
})

describe('country create default vs update patch', () => {
  it('defaults country to US when omitted, but marks countryProvided false', () => {
    const { normalized, issues } = normalizeLocationImportRow(baseRow())
    expect(issues).toEqual([])
    expect(normalized!.country).toBe('US')
    expect(normalized!.countryProvided).toBe(false)
  })

  it('omits country from update patch when not provided', () => {
    const { normalized } = normalizeLocationImportRow(
      baseRow({ phone: '(614) 555-1000', state: 'OH' }),
    )
    const patch = patchPayloadFromNormalized(normalized!)
    expect(patch.country).toBeUndefined()
    expect(patch.phone).toBe('+16145551000')
    expect(patch.state).toBe('OH')
  })

  it('includes country in update patch when provided', () => {
    const { normalized } = normalizeLocationImportRow(baseRow({ country: 'ca' }))
    expect(normalized!.countryProvided).toBe(true)
    const patch = patchPayloadFromNormalized(normalized!)
    expect(patch.country).toBe('CA')
  })
})
