import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { LocationImportRow } from '@quiver/types'
import {
  findLocationDuplicateCandidates,
  normalizeLocationImportRow,
  patchPayloadFromNormalized,
  resolveOperatingUnitRef,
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
      operatingUnit: null,
      operatingUnitProvided: false,
      operatingUnitId: undefined,
      locationTags: null,
      locationTagsProvided: false,
      locationTagIds: undefined,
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

describe('resolveOperatingUnitRef', () => {
  type OuRow = {
    id: number
    orgId: number
    slug: string
    code: string | null
    name: string
    deactivatedAt: Date | null
  }

  function makeDs(rows: OuRow[]): DataSource {
    return {
      getRepository: () => ({
        findOne: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          return (
            rows.find(
              (r) =>
                r.orgId === where.orgId &&
                r.slug === where.slug &&
                r.deactivatedAt == null,
            ) ?? null
          )
        }),
        find: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          return rows.filter((r) => {
            if (r.orgId !== where.orgId || r.deactivatedAt != null) return false
            if (where.code !== undefined) return r.code === where.code
            if (where.name !== undefined) return r.name === where.name
            return false
          })
        }),
      }),
    } as unknown as DataSource
  }

  const rows: OuRow[] = [
    {
      id: 1,
      orgId: 10,
      slug: 'midwest',
      code: 'MW',
      name: 'Midwest Region',
      deactivatedAt: null,
    },
    {
      id: 2,
      orgId: 10,
      slug: 'dup-a',
      code: null,
      name: 'Shared Name',
      deactivatedAt: null,
    },
    {
      id: 3,
      orgId: 10,
      slug: 'dup-b',
      code: null,
      name: 'Shared Name',
      deactivatedAt: null,
    },
    {
      id: 4,
      orgId: 99,
      slug: 'other-org',
      code: 'MW',
      name: 'Other Org Unit',
      deactivatedAt: null,
    },
  ]

  it('resolves by slug, then unique code, then unique name', async () => {
    const ds = makeDs(rows)
    expect(await resolveOperatingUnitRef(ds, 10, 'midwest', true)).toEqual({
      id: 1,
      error: null,
    })
    expect(await resolveOperatingUnitRef(ds, 10, 'MW', true)).toEqual({ id: 1, error: null })
    expect(await resolveOperatingUnitRef(ds, 10, 'Midwest Region', true)).toEqual({
      id: 1,
      error: null,
    })
  })

  it('clears when provided empty and errors on ambiguous name', async () => {
    const ds = makeDs(rows)
    expect(await resolveOperatingUnitRef(ds, 10, '', true)).toEqual({ id: null, error: null })
    expect(await resolveOperatingUnitRef(ds, 10, null, true)).toEqual({ id: null, error: null })
    const ambiguous = await resolveOperatingUnitRef(ds, 10, 'Shared Name', true)
    expect(ambiguous.id).toBeUndefined()
    expect(ambiguous.error).toMatch(/matches multiple/)
  })

  it('does not resolve units from another practice', async () => {
    const ds = makeDs(rows)
    // Same code exists on org 99; lookup is scoped to ownerOrgId 10 and hits slug/code/name only there.
    const miss = await resolveOperatingUnitRef(ds, 10, 'other-org', true)
    expect(miss.id).toBeUndefined()
    expect(miss.error).toMatch(/must match an active operating unit/)
  })

  it('skips resolution when the column was not provided', async () => {
    const ds = makeDs(rows)
    expect(await resolveOperatingUnitRef(ds, 10, 'midwest', false)).toEqual({
      id: undefined,
      error: null,
    })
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
