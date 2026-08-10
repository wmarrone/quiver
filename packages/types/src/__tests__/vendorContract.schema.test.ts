import { describe, expect, it } from 'vitest'
import {
  createVendorContractRequestSchema,
  patchVendorContractRequestSchema,
} from '../schemas/vendorContract.js'

describe('vendorContract schemas', () => {
  it('accepts valid location-scoped create body', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'location',
      locationSlug: 'abc123',
      vendorSlug: 'vend01',
      contractType: 'hvac',
      amountCents: 15050,
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.amountCents).toBe('15050')
    }
  })

  it('accepts negative amountCents (vendor credit)', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'location',
      locationSlug: 'abc123',
      vendorSlug: 'vend01',
      contractType: 'other',
      amountCents: '-10000',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.amountCents).toBe('-10000')
    }
  })

  it('accepts practice-scoped create with applies-to and insurance', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'insurance',
      insuranceType: 'general_liability',
      appliesToLocationSlugs: ['loc001'],
    })
    expect(r.success).toBe(true)
  })

  it('rejects location scope without locationSlug', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'location',
      vendorSlug: 'vend01',
      contractType: 'rent',
    })
    expect(r.success).toBe(false)
  })

  it('rejects practice scope with locationSlug', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      locationSlug: 'abc123',
      vendorSlug: 'vend01',
      contractType: 'rent',
    })
    expect(r.success).toBe(false)
  })

  it('rejects insuranceType when contractType is not insurance', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'rent',
      insuranceType: 'property',
    })
    expect(r.success).toBe(false)
  })

  it('rejects insurance contract without insuranceType', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'insurance',
    })
    expect(r.success).toBe(false)
  })

  it('rejects appliesTo when scope is location', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'location',
      locationSlug: 'abc123',
      vendorSlug: 'vend01',
      contractType: 'rent',
      appliesToLocationSlugs: ['loc001'],
    })
    expect(r.success).toBe(false)
  })

  it('accepts network-scoped create with appliesToPracticeSlugs', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'network',
      vendorSlug: 'vend01',
      contractType: 'insurance',
      insuranceType: 'general_liability',
      appliesToPracticeSlugs: ['prac01', 'prac02'],
    })
    expect(r.success).toBe(true)
  })

  it('rejects network scope with locationSlug', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'network',
      locationSlug: 'abc123',
      vendorSlug: 'vend01',
      contractType: 'rent',
    })
    expect(r.success).toBe(false)
  })

  it('rejects network scope with appliesToLocationSlugs', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'network',
      vendorSlug: 'vend01',
      contractType: 'rent',
      appliesToLocationSlugs: ['loc001'],
    })
    expect(r.success).toBe(false)
  })

  it('rejects practice scope with appliesToPracticeSlugs', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'rent',
      appliesToPracticeSlugs: ['prac01'],
    })
    expect(r.success).toBe(false)
  })

  it('rejects empty patch', () => {
    const r = patchVendorContractRequestSchema.safeParse({})
    expect(r.success).toBe(false)
  })

  it('accepts a partial patch of scope=location without locationSlug (controller resolves it)', () => {
    const r = patchVendorContractRequestSchema.safeParse({ scope: 'location' })
    expect(r.success).toBe(true)
  })

  it('still rejects patch scope=practice with locationSlug', () => {
    const r = patchVendorContractRequestSchema.safeParse({
      scope: 'practice',
      locationSlug: 'abc123',
    })
    expect(r.success).toBe(false)
  })

  it('rejects orgId on create', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'rent',
      orgId: 1,
    })
    expect(r.success).toBe(false)
  })
})
