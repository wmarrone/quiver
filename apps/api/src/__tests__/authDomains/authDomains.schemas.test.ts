import { createAuthDomainRequestSchema, patchAuthDomainRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { parseBody } from '../../util/zodBody'

describe('createAuthDomainRequestSchema', () => {
  it('accepts oidc with client_id, client_secret, oidc_issuer', () => {
    const r = parseBody(
      {
        domain: 'acme.com',
        providerType: 'oidc_generic',
        providerConfig: {
          client_id: 'cid',
          client_secret: 'sec',
          oidc_issuer: 'https://idp.example.com',
        },
      },
      createAuthDomainRequestSchema,
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.domain).toBe('acme.com')
    }
  })

  it('rejects oidc create without client_secret', () => {
    const r = parseBody(
      {
        domain: 'acme.com',
        providerType: 'oidc_generic',
        providerConfig: {
          client_id: 'cid',
          oidc_issuer: 'https://idp.example.com',
        },
      },
      createAuthDomainRequestSchema,
    )
    expect(r.ok).toBe(false)
  })

  it('accepts cognito_native with empty providerConfig', () => {
    const r = parseBody(
      {
        domain: 'acme.com',
        providerType: 'cognito_native',
        providerConfig: {},
      },
      createAuthDomainRequestSchema,
    )
    expect(r.ok).toBe(true)
  })

  it('accepts cognito_native with emailOtpLoginEnabled', () => {
    const r = parseBody(
      {
        domain: 'acme.com',
        providerType: 'cognito_native',
        providerConfig: {},
        emailOtpLoginEnabled: true,
      },
      createAuthDomainRequestSchema,
    )
    expect(r.ok).toBe(true)
  })

  it('rejects emailOtpLoginEnabled for oidc', () => {
    const r = parseBody(
      {
        domain: 'acme.com',
        providerType: 'oidc_generic',
        providerConfig: {
          client_id: 'cid',
          client_secret: 'sec',
          oidc_issuer: 'https://idp.example.com',
        },
        emailOtpLoginEnabled: true,
      },
      createAuthDomainRequestSchema,
    )
    expect(r.ok).toBe(false)
  })
})

describe('patchAuthDomainRequestSchema', () => {
  it('merges saml with metadata_url', () => {
    const r = parseBody(
      { providerConfig: { metadata_url: 'https://idp/saml' } },
      patchAuthDomainRequestSchema('saml_generic'),
    )
    expect(r.ok).toBe(true)
  })

  it('accepts emailOtpLoginEnabled patch for cognito_native', () => {
    const r = parseBody(
      { providerConfig: {}, emailOtpLoginEnabled: true },
      patchAuthDomainRequestSchema('cognito_native'),
    )
    expect(r.ok).toBe(true)
  })
})
