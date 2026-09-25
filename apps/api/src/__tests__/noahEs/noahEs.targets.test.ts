import { describe, expect, it } from 'vitest'
import { resolveNoahEsTarget } from '../../services/noahEs/noahEsTargets'

describe('resolveNoahEsTarget', () => {
  it('fails closed for an empty or unknown name', () => {
    for (const name of ['', 'eu', 'prod']) {
      const bundle = resolveNoahEsTarget(name)
      expect(bundle.issuer).toBe('')
      expect(bundle.jwksUrl).toBe('')
      expect(bundle.authorizeUrl).toBe('')
      expect(bundle.tokenUrl).toBe('')
      expect(bundle.idpHosts).toEqual([])
      expect(bundle.apiHosts).toEqual([])
      expect(bundle.portalHosts).toEqual([])
    }
  })

  it('returns the QA hosts and keeps the issuer trailing slash', () => {
    const bundle = resolveNoahEsTarget('qa')
    expect(bundle.issuer).toBe('https://idp-qa-eu.himsa-sso.com/')
    expect(bundle.jwksUrl).toBe('https://idp-qa-eu.himsa-sso.com/.well-known/jwks')
    expect(bundle.authorizeUrl).toBe('https://idp-qa-eu.himsa-sso.com/connect/authorize')
    expect(bundle.tokenUrl).toBe('https://idp-qa-eu.himsa-sso.com/connect/token')
    expect(bundle.idpHosts).toEqual(['idp-qa-eu.himsa-sso.com'])
    expect(bundle.apiHosts).toEqual(['api.qa.eu.noah-es.com'])
    expect(bundle.portalHosts).toEqual(['portal.qa.eu.noah-es.com'])
  })

  it('returns the US hosts and keeps the issuer trailing slash', () => {
    const bundle = resolveNoahEsTarget(' US ')
    expect(bundle.issuer).toBe('https://idp-us.himsa-sso.com/')
    expect(bundle.jwksUrl).toBe('https://idp-us.himsa-sso.com/.well-known/jwks')
    expect(bundle.authorizeUrl).toBe('https://idp-us.himsa-sso.com/connect/authorize')
    expect(bundle.tokenUrl).toBe('https://idp-us.himsa-sso.com/connect/token')
    expect(bundle.idpHosts).toEqual(['idp-us.himsa-sso.com'])
    expect(bundle.apiHosts).toEqual(['api.us.noah-es.com'])
    expect(bundle.portalHosts).toEqual(['portal.us.noah-es.com'])
  })
})
