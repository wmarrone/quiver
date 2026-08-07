import { describe, expect, it } from 'vitest'
import { patchOrgProfileRequestSchema } from '../schemas/orgProfile.js'
import { isEntityStructureKey, ENTITY_STRUCTURES } from '../entityStructures.js'

describe('entityStructures vocabulary', () => {
  it('exposes expected keys and isEntityStructureKey guard', () => {
    expect(ENTITY_STRUCTURES.map((t) => t.key)).toEqual([
      'llc',
      's_corp',
      'c_corp',
      'pc',
      'pllc',
      'other',
    ])
    expect(isEntityStructureKey('llc')).toBe(true)
    expect(isEntityStructureKey('partnership')).toBe(false)
  })
})

describe('patchOrgProfileRequestSchema', () => {
  it('accepts a valid patch with operational fields', () => {
    const r = patchOrgProfileRequestSchema.safeParse({
      legalNames: ['Acme Audiology LLC'],
      dbaNames: ['Acme Hearing'],
      taxId: '12-3456789',
      entityStructure: 'llc',
      yearFounded: 2010,
      hqAddressLine1: '100 Main St',
      hqCity: 'Columbus',
      hqState: 'OH',
      hqPostalCode: '43215',
      hqCountry: 'us',
      acquisitionDate: '2024-01-15',
      ownerContactSlug: 'abc123xyz',
      primaryContactSlug: null,
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.hqCountry).toBe('US')
      expect(r.data.primaryContactSlug).toBeNull()
    }
  })

  it('rejects empty patch', () => {
    const r = patchOrgProfileRequestSchema.safeParse({})
    expect(r.success).toBe(false)
  })

  it('rejects invalid entityStructure key', () => {
    const r = patchOrgProfileRequestSchema.safeParse({ entityStructure: 'partnership' })
    expect(r.success).toBe(false)
  })

  it('rejects out-of-range yearFounded', () => {
    expect(patchOrgProfileRequestSchema.safeParse({ yearFounded: 1700 }).success).toBe(false)
    expect(patchOrgProfileRequestSchema.safeParse({ yearFounded: 2200 }).success).toBe(false)
  })

  it('rejects too many legal names', () => {
    const r = patchOrgProfileRequestSchema.safeParse({
      legalNames: Array.from({ length: 21 }, (_, i) => `Name ${i}`),
    })
    expect(r.success).toBe(false)
  })

  it('rejects unknown keys (strict)', () => {
    const r = patchOrgProfileRequestSchema.safeParse({ taxId: '123456789', orgId: 9 })
    expect(r.success).toBe(false)
  })

  it('rejects invalid EIN taxId', () => {
    expect(patchOrgProfileRequestSchema.safeParse({ taxId: '1' }).success).toBe(false)
  })
})
