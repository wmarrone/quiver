import { createContactRequestSchema, createVendorRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  contactCreateBodyLegacyKeys,
  parseBody,
  vendorCreateBodyLegacyKeys,
} from '../../util/zodBody'

describe('contact/vendor request schemas via parseBody', () => {
  it('rejects orgId on contact create with friendly message', () => {
    const r = parseBody(
      { firstName: 'Jane', lastName: 'Doe', orgId: 9 },
      createContactRequestSchema,
      {
        baseLegacyKeys: contactCreateBodyLegacyKeys,
      },
    )
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toMatch(/organization context/i)
    }
  })

  it('rejects orgId on vendor create with friendly message', () => {
    const r = parseBody({ name: 'Acme', orgId: 9 }, createVendorRequestSchema, {
      baseLegacyKeys: vendorCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toMatch(/organization context/i)
    }
  })

  it('accepts vendor create with defaultContactSlug', () => {
    const r = parseBody(
      { name: 'Acme', defaultContactSlug: 'contactslug01' },
      createVendorRequestSchema,
      { baseLegacyKeys: vendorCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(true)
  })
})
