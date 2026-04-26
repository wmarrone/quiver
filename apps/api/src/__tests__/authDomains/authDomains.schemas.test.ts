import { describe, expect, it } from 'vitest'
import { parseCreateAuthDomainBody, parsePatchAuthDomainBody } from '../../schemas/authDomains'

describe('parseCreateAuthDomainBody', () => {
  it('accepts oidc with client_id, client_secret, oidc_issuer', () => {
    const r = parseCreateAuthDomainBody({
      domain: 'acme.com',
      providerType: 'oidc_generic',
      providerConfig: {
        client_id: 'cid',
        client_secret: 'sec',
        oidc_issuer: 'https://idp.example.com',
      },
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.domain).toBe('acme.com')
    }
  })

  it('rejects oidc create without client_secret', () => {
    const r = parseCreateAuthDomainBody({
      domain: 'acme.com',
      providerType: 'oidc_generic',
      providerConfig: {
        client_id: 'cid',
        oidc_issuer: 'https://idp.example.com',
      },
    })
    expect(r.ok).toBe(false)
  })

  it('accepts cognito_native with empty providerConfig', () => {
    const r = parseCreateAuthDomainBody({
      domain: 'acme.com',
      providerType: 'cognito_native',
      providerConfig: {},
    })
    expect(r.ok).toBe(true)
  })
})

describe('parsePatchAuthDomainBody', () => {
  it('merges saml with metadata_url', () => {
    const r = parsePatchAuthDomainBody(
      {
        providerConfig: { metadata_url: 'https://idp/saml' },
      },
      'saml_generic',
    )
    expect(r.ok).toBe(true)
  })
})
