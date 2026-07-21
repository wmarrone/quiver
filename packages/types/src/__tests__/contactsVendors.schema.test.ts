import { describe, expect, it } from 'vitest'
import { createContactRequestSchema, patchContactRequestSchema } from '../schemas/contacts.js'
import { createVendorRequestSchema, patchVendorRequestSchema } from '../schemas/vendors.js'

describe('createContactRequestSchema', () => {
  it('accepts minimal valid body', () => {
    const r = createContactRequestSchema.safeParse({ firstName: 'Jane', lastName: 'Doe' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.email).toBeNull()
      expect(r.data.phone).toBeNull()
      expect(r.data.prefix).toBeNull()
      expect(r.data.suffix).toBeNull()
    }
  })

  it('normalizes email to lowercase', () => {
    const r = createContactRequestSchema.safeParse({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'Jane.Doe@Example.COM',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.email).toBe('jane.doe@example.com')
    }
  })

  it('rejects empty firstName', () => {
    expect(createContactRequestSchema.safeParse({ firstName: '  ', lastName: 'Doe' }).success).toBe(
      false,
    )
  })

  it('rejects empty lastName', () => {
    expect(
      createContactRequestSchema.safeParse({ firstName: 'Jane', lastName: '  ' }).success,
    ).toBe(false)
  })

  it('rejects orgId', () => {
    expect(
      createContactRequestSchema.safeParse({ firstName: 'Jane', lastName: 'Doe', orgId: 1 })
        .success,
    ).toBe(false)
  })
})

describe('patchContactRequestSchema', () => {
  it('requires at least one field', () => {
    expect(patchContactRequestSchema.safeParse({}).success).toBe(false)
  })

  it('accepts clearing email', () => {
    const r = patchContactRequestSchema.safeParse({ email: null })
    expect(r.success).toBe(true)
  })
})

describe('createVendorRequestSchema', () => {
  it('accepts minimal valid body and defaults country to US', () => {
    const r = createVendorRequestSchema.safeParse({ name: 'Acme HVAC' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.country).toBe('US')
      expect(r.data.defaultContactSlug).toBeNull()
    }
  })

  it('accepts defaultContactSlug', () => {
    const r = createVendorRequestSchema.safeParse({
      name: 'Acme',
      defaultContactSlug: 'abc123',
    })
    expect(r.success).toBe(true)
  })

  it('rejects invalid defaultContactSlug', () => {
    expect(
      createVendorRequestSchema.safeParse({ name: 'Acme', defaultContactSlug: 'bad_slug' }).success,
    ).toBe(false)
  })

  it('rejects orgId', () => {
    expect(createVendorRequestSchema.safeParse({ name: 'Acme', orgId: 1 }).success).toBe(false)
  })
})

describe('patchVendorRequestSchema', () => {
  it('requires at least one field', () => {
    expect(patchVendorRequestSchema.safeParse({}).success).toBe(false)
  })

  it('accepts clearing defaultContactSlug', () => {
    const r = patchVendorRequestSchema.safeParse({ defaultContactSlug: null })
    expect(r.success).toBe(true)
  })
})
