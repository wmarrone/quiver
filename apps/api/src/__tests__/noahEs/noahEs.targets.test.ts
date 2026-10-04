import { describe, expect, it } from 'vitest'
import { resolveNoahEsTarget } from '../../services/noahEs/noahEsTargets'

describe('resolveNoahEsTarget', () => {
  it('fails closed for an empty or unknown name', () => {
    for (const name of ['', 'eu', 'prod']) {
      const bundle = resolveNoahEsTarget(name)
      expect(bundle.name).toBe('')
      expect(bundle.tokenUrl).toBe('')
      expect(bundle.tokenHosts).toEqual([])
      expect(bundle.apiBaseUrl).toBe('')
      expect(bundle.apiHosts).toEqual([])
      expect(bundle.portalHosts).toEqual([])
      expect(bundle.eventSubscriptions).toBe(false)
    }
  })

  it('returns the QA hosts and does not allow the EU production portal', () => {
    const bundle = resolveNoahEsTarget('qa')
    expect(bundle.name).toBe('qa')
    expect(bundle.tokenUrl).toBe('https://idp-qa-eu.himsa-sso.com/connect/token')
    expect(bundle.tokenHosts).toEqual(['idp-qa-eu.himsa-sso.com'])
    expect(bundle.apiBaseUrl).toBe('https://api.qa.eu.noah-es.com')
    expect(bundle.apiHosts).toEqual(['api.qa.eu.noah-es.com'])
    expect(bundle.portalHosts).toEqual(['portal.qa.eu.noah-es.com'])
    expect(bundle.portalHosts).not.toContain('portal.eu.noah-es.com')
    expect(bundle.eventSubscriptions).toBe(true)
  })

  it('returns the US hosts', () => {
    const bundle = resolveNoahEsTarget(' US ')
    expect(bundle.name).toBe('us')
    expect(bundle.tokenUrl).toBe('https://idp-us.himsa-sso.com/connect/token')
    expect(bundle.tokenHosts).toEqual(['idp-us.himsa-sso.com'])
    expect(bundle.apiBaseUrl).toBe('https://api.us.noah-es.com')
    expect(bundle.apiHosts).toEqual(['api.us.noah-es.com'])
    expect(bundle.portalHosts).toEqual(['portal.us.noah-es.com'])
    expect(bundle.eventSubscriptions).toBe(false)
  })
})
