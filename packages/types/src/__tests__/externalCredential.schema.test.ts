import { describe, expect, it } from 'vitest'
import {
  createExternalCredentialRequestSchema,
  patchExternalCredentialRequestSchema,
  rotateExternalCredentialSecretRequestSchema,
} from '../schemas/externalCredential.js'

describe('createExternalCredentialRequestSchema', () => {
  it('accepts a valid create body', () => {
    const r = createExternalCredentialRequestSchema.safeParse({
      hostType: 'vendor',
      hostSlug: 'vendorslug123456789012',
      label: 'Warranty portal',
      password: 'password1',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.portalUrl).toBeNull()
      expect(r.data.username).toBeNull()
      expect(r.data.notes).toBeNull()
    }
  })

  it('rejects short passwords', () => {
    expect(
      createExternalCredentialRequestSchema.safeParse({
        hostType: 'org',
        hostSlug: 'orgslug123456789012345',
        label: 'X',
        password: 'short',
      }).success,
    ).toBe(false)
  })

  it('rejects unknown host types', () => {
    expect(
      createExternalCredentialRequestSchema.safeParse({
        hostType: 'contact',
        hostSlug: 'contactslug12345678901',
        label: 'X',
        password: 'password1',
      }).success,
    ).toBe(false)
  })
})

describe('patchExternalCredentialRequestSchema', () => {
  it('requires at least one field', () => {
    expect(patchExternalCredentialRequestSchema.safeParse({}).success).toBe(false)
  })

  it('accepts label-only patch', () => {
    expect(patchExternalCredentialRequestSchema.safeParse({ label: 'New label' }).success).toBe(
      true,
    )
  })
})

describe('rotateExternalCredentialSecretRequestSchema', () => {
  it('accepts password with optional note', () => {
    const r = rotateExternalCredentialSecretRequestSchema.safeParse({
      password: 'newpassword1',
      note: 'Vendor reset',
    })
    expect(r.success).toBe(true)
  })
})
