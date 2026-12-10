import { describe, expect, it } from 'vitest'
import {
  createExternalCredentialRequestSchema,
  externalCredentialFormSchema,
  externalCredentialMetadataFormSchema,
  listExternalCredentialsQuerySchema,
  patchExternalCredentialRequestSchema,
  rotateExternalCredentialSecretRequestSchema,
} from '../schemas/externalCredential.js'

describe('createExternalCredentialRequestSchema', () => {
  it('accepts a valid create body with credentialType', () => {
    const r = createExternalCredentialRequestSchema.safeParse({
      hostType: 'vendor',
      hostSlug: 'vendorslug123456789012',
      credentialType: 'vendor_portal',
      label: 'Warranty portal',
      password: 'password1',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.credentialType).toBe('vendor_portal')
      expect(r.data.linkedContractSlug).toBeNull()
      expect(r.data.portalUrl).toBeNull()
      expect(r.data.username).toBeNull()
      expect(r.data.notes).toBeNull()
    }
  })

  it('requires credentialType on every host type', () => {
    const r = createExternalCredentialRequestSchema.safeParse({
      hostType: 'org',
      hostSlug: 'orgslug123456789012345',
      label: 'Missing type',
      password: 'password1',
    })
    expect(r.success).toBe(false)
  })

  it('rejects unknown credentialType', () => {
    const r = createExternalCredentialRequestSchema.safeParse({
      hostType: 'org',
      hostSlug: 'orgslug123456789012345',
      credentialType: 'mystery_portal',
      label: 'Bad type',
      password: 'password1',
    })
    expect(r.success).toBe(false)
  })

  it('accepts linkedContractSlug on org and location hosts', () => {
    for (const hostType of ['org', 'location'] as const) {
      const r = createExternalCredentialRequestSchema.safeParse({
        hostType,
        hostSlug: 'hostslug12345678901234',
        credentialType: 'utility_account',
        linkedContractSlug: 'contractslug1234567890',
        label: 'Power portal',
        password: 'password1',
      })
      expect(r.success).toBe(true)
    }
  })

  it('rejects linkedContractSlug on non-practice/non-location hosts', () => {
    for (const hostType of [
      'vendor',
      'vendor_contract',
      'equipment',
      'insurance_policy',
    ] as const) {
      const r = createExternalCredentialRequestSchema.safeParse({
        hostType,
        hostSlug: 'hostslug12345678901234',
        credentialType: 'vendor_portal',
        linkedContractSlug: 'contractslug1234567890',
        label: 'Portal',
        password: 'password1',
      })
      expect(r.success).toBe(false)
    }
  })

  it('rejects short passwords', () => {
    expect(
      createExternalCredentialRequestSchema.safeParse({
        hostType: 'org',
        hostSlug: 'orgslug123456789012345',
        credentialType: 'software_it_login',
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
        credentialType: 'other',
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

  it('accepts credentialType update and rejects null credentialType', () => {
    expect(
      patchExternalCredentialRequestSchema.safeParse({ credentialType: 'bank_financing' }).success,
    ).toBe(true)
    expect(patchExternalCredentialRequestSchema.safeParse({ credentialType: null }).success).toBe(
      false,
    )
    expect(
      patchExternalCredentialRequestSchema.safeParse({ credentialType: 'invalid' }).success,
    ).toBe(false)
  })

  it('accepts linkedContractSlug set or cleared to null', () => {
    expect(
      patchExternalCredentialRequestSchema.safeParse({
        linkedContractSlug: 'contractslug1234567890',
      }).success,
    ).toBe(true)
    expect(
      patchExternalCredentialRequestSchema.safeParse({ linkedContractSlug: null }).success,
    ).toBe(true)
  })
})

describe('listExternalCredentialsQuerySchema', () => {
  it('accepts empty query and ignores extra unknown query keys (Bob 4)', () => {
    const r = listExternalCredentialsQuerySchema.safeParse({
      utm_source: 'dashboard',
      unusedKey: 'abc',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.includeDeactivated).toBe(false)
    }
  })

  it('accepts linkedContractSlug filter and rejects combining it with hostType or hostSlug', () => {
    expect(
      listExternalCredentialsQuerySchema.safeParse({
        linkedContractSlug: 'contractslug1234567890',
      }).success,
    ).toBe(true)
    expect(
      listExternalCredentialsQuerySchema.safeParse({
        linkedContractSlug: 'contractslug1234567890',
        hostType: 'org',
      }).success,
    ).toBe(false)
    expect(
      listExternalCredentialsQuerySchema.safeParse({
        linkedContractSlug: '   ',
      }).success,
    ).toBe(false)
  })

  it('accepts valid credentialType filter and rejects unknown credentialType', () => {
    expect(
      listExternalCredentialsQuerySchema.safeParse({ credentialType: 'payer_portal' }).success,
    ).toBe(true)
    expect(
      listExternalCredentialsQuerySchema.safeParse({ credentialType: 'not_a_type' }).success,
    ).toBe(false)
  })

  it('rejects hostSlug without hostType and invalid hostType', () => {
    expect(listExternalCredentialsQuerySchema.safeParse({ hostSlug: 'abc123' }).success).toBe(false)
    expect(listExternalCredentialsQuerySchema.safeParse({ hostType: 'contact' }).success).toBe(
      false,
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

describe('UI form schemas', () => {
  it('requires credentialType on create form and allows blank on edit metadata form', () => {
    expect(
      externalCredentialFormSchema.safeParse({
        credentialType: '',
        label: 'Portal',
        password: 'password1',
      }).success,
    ).toBe(false)
    expect(
      externalCredentialFormSchema.safeParse({
        credentialType: 'vendor_portal',
        label: 'Portal',
        password: 'password1',
      }).success,
    ).toBe(true)
    expect(
      externalCredentialMetadataFormSchema.safeParse({
        credentialType: '',
        label: 'Legacy row',
      }).success,
    ).toBe(true)
    expect(
      externalCredentialMetadataFormSchema.safeParse({
        credentialType: 'government_tax_portal',
        label: 'Legacy row',
      }).success,
    ).toBe(true)
  })
})
