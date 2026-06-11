import { describe, expect, it } from 'vitest'
import {
  buildProviderConfig,
  createAuthDomainFormSchema,
  createAuthDomainRequestSchema,
  editAuthDomainFormSchema,
} from '../schemas/authDomains.js'

describe('createAuthDomainFormSchema', () => {
  it('accepts cognito_native with no provider config fields', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'cognito_native',
    })
    expect(r.success).toBe(true)
  })

  it('rejects a full email address as domain', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'aud@acme.example.com',
      providerType: 'cognito_native',
    })
    expect(r.success).toBe(false)
  })

  it('rejects OIDC without client_id and client_secret', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'oidc_generic',
    })
    expect(r.success).toBe(false)
    if (r.success) return
    const paths = r.error.issues.map((i) => i.path.join('.'))
    expect(paths).toContain('clientId')
    expect(paths).toContain('clientSecret')
  })

  it('rejects SAML without metadata', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'saml_generic',
    })
    expect(r.success).toBe(false)
  })

  it('accepts SAML with metadata_url', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'saml_generic',
      metadataUrl: 'https://idp.example/metadata.xml',
    })
    expect(r.success).toBe(true)
  })

  it('rejects Microsoft Entra without oidc_issuer', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'microsoft_entra',
      clientId: 'cid',
      clientSecret: 'csec',
    })
    expect(r.success).toBe(false)
  })

  it('rejects Microsoft Entra issuer missing /v2.0 suffix', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'microsoft_entra',
      clientId: 'cid',
      clientSecret: 'csec',
      oidcIssuer: 'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111',
    })
    expect(r.success).toBe(false)
    if (r.success) return
    expect(r.error.issues.some((i) => i.path.join('.') === 'oidcIssuer')).toBe(true)
  })

  it('accepts Microsoft Entra issuer with /v2.0 suffix', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'microsoft_entra',
      clientId: 'cid',
      clientSecret: 'csec',
      oidcIssuer: 'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/v2.0',
    })
    expect(r.success).toBe(true)
  })

  it('rejects emailOtpLoginEnabled for non-cognito_native', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'oidc_generic',
      clientId: 'cid',
      clientSecret: 'sec',
      emailOtpLoginEnabled: true,
    })
    expect(r.success).toBe(false)
  })

  it('accepts emailOtpLoginEnabled for cognito_native', () => {
    const r = createAuthDomainFormSchema.safeParse({
      domain: 'acme.example',
      providerType: 'cognito_native',
      emailOtpLoginEnabled: true,
    })
    expect(r.success).toBe(true)
  })
})

describe('createAuthDomainRequestSchema', () => {
  it('rejects emailOtpLoginEnabled on OIDC API body', () => {
    const r = createAuthDomainRequestSchema.safeParse({
      domain: 'acme.example',
      providerType: 'oidc_generic',
      providerConfig: { client_id: 'x', client_secret: 'y', oidc_issuer: 'https://i/' },
      emailOtpLoginEnabled: true,
    })
    expect(r.success).toBe(false)
  })
})

describe('buildProviderConfig', () => {
  it('returns empty object for cognito_native', () => {
    const cfg = buildProviderConfig({
      providerType: 'cognito_native',
    })
    expect(cfg).toEqual({})
  })

  it('builds OIDC config with snake_case keys', () => {
    const cfg = buildProviderConfig({
      providerType: 'oidc_generic',
      clientId: 'cid',
      clientSecret: 'csec',
      oidcIssuer: 'https://idp.example/',
      authorizeScopes: 'openid email',
    })
    expect(cfg).toEqual({
      client_id: 'cid',
      client_secret: 'csec',
      oidc_issuer: 'https://idp.example/',
      authorize_scopes: 'openid email',
    })
  })

  it('builds SAML config with metadata_url', () => {
    const cfg = buildProviderConfig({
      providerType: 'saml_generic',
      metadataUrl: 'https://idp.example/metadata.xml',
      idpSignout: true,
    })
    expect(cfg).toEqual({
      metadata_url: 'https://idp.example/metadata.xml',
      idp_signout: true,
    })
  })
})

describe('editAuthDomainFormSchema', () => {
  it('does not require client_secret on edit', () => {
    const r = editAuthDomainFormSchema.safeParse({
      providerType: 'oidc_generic',
      clientId: 'cid',
    })
    expect(r.success).toBe(true)
  })
})
