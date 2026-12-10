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

  it('accepts the new contract and insurance keys', () => {
    for (const contractType of [
      'payer_agreement',
      'marketing',
      'practice_software',
      'it_services',
      'referral_partnership',
      'equipment_rental',
      'peo',
      'debt_financing',
      'oem_supply',
    ]) {
      const r = createVendorContractRequestSchema.safeParse({
        scope: 'practice',
        vendorSlug: 'vend01',
        contractType,
      })
      expect(r.success, contractType).toBe(true)
    }
    const insurance = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'insurance',
      insuranceType: 'directors_officers',
    })
    expect(insurance.success).toBe(true)
  })

  it('rejects an unknown, cross-vocabulary, or code-like contract or insurance key', () => {
    const rejected = [
      { contractType: 'not_a_type' },
      { contractType: 'consumer_credit' },
      { contractType: '12' },
      { contractType: '19' },
      { contractType: '20' },
      { contractType: 'insurance', insuranceType: 'payer_agreement' },
      { contractType: 'insurance', insuranceType: 'debt_financing' },
      { contractType: 'insurance', insuranceType: 'oem_supply' },
      { contractType: 'insurance', insuranceType: '12' },
      { contractType: 'insurance', insuranceType: '19' },
      { contractType: 'insurance', insuranceType: '20' },
      { contractType: 'rent', insuranceType: 'directors_officers' },
    ]
    for (const extra of rejected) {
      const r = createVendorContractRequestSchema.safeParse({
        scope: 'practice',
        vendorSlug: 'vend01',
        ...extra,
      })
      expect(r.success, JSON.stringify(extra)).toBe(false)
    }
  })

  it('QVR-200-AC1 accepts 20 rent steps and refuses 21, a zero amount, and a duplicate date', () => {
    const step = (date: string, amount: number) => ({
      effectiveDate: date,
      amountCents: amount,
      note: null,
    })
    const twenty = Array.from({ length: 20 }, (_, index) =>
      step(`2027-01-${String(index + 1).padStart(2, '0')}`, 100),
    )
    const accepted = patchVendorContractRequestSchema.safeParse({ steps: twenty })
    expect(accepted.success).toBe(true)
    const twentyOne = patchVendorContractRequestSchema.safeParse({
      steps: [...twenty, step('2027-02-01', 100)],
    })
    expect(twentyOne.success).toBe(false)
    const zero = patchVendorContractRequestSchema.safeParse({
      steps: [step('2027-03-01', 0)],
    })
    expect(zero.success).toBe(false)
    const duplicate = patchVendorContractRequestSchema.safeParse({
      steps: [step('2027-04-01', 100), step('2027-04-01', 200)],
    })
    expect(duplicate.success).toBe(false)
    if (!duplicate.success) {
      expect(
        duplicate.error.issues.some(
          (issue) => issue.message === 'Two active rent steps cannot share an effective date.',
        ),
      ).toBe(true)
    }
    const extra = patchVendorContractRequestSchema.safeParse({
      steps: [{ effectiveDate: '2027-05-01', amountCents: 100, activeEffectiveDate: '2027-05-01' }],
    })
    expect(extra.success).toBe(false)
  })

  it('QVR-200-AC1 refuses a client slug on create', () => {
    const created = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'rent',
      steps: [{ slug: 'clientslug', effectiveDate: '2027-01-01', amountCents: 100 }],
    })
    expect(created.success).toBe(false)
    if (!created.success) {
      expect(
        created.error.issues.some(
          (issue) => issue.message === 'slug is not allowed when creating a rent step',
        ),
      ).toBe(true)
    }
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
