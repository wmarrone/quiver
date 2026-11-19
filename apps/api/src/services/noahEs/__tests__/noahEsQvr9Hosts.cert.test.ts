import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { allowlistedHttpsUrl, allowlistedPortalUrl } from '../allowlist'
import { resolveNoahEsTarget } from '../noahEsTargets'

const source = readFileSync(path.join(__dirname, '../noahEsTargets.ts'), 'utf8')

describe('NOAH ES host allowlist', () => {
  it('rejects a lookalike host on both targets for the api, token, and portal lists', () => {
    for (const name of ['qa', 'us'] as const) {
      const bundle = resolveNoahEsTarget(name)
      const lists = [bundle.apiHosts, bundle.tokenHosts, bundle.portalHosts]
      expect(lists.every((hosts) => hosts.length > 0)).toBe(true)
      for (const hosts of lists) {
        for (const host of hosts) {
          expect(allowlistedHttpsUrl(`https://${host}/`, hosts)?.hostname).toBe(host)
          expect(allowlistedHttpsUrl(`https://evil.${host}/`, hosts)).toBeNull()
          expect(allowlistedHttpsUrl(`https://not${host}/`, hosts)).toBeNull()
          const approve = `https://${host}/ManageAppConnections/Approve`
          expect(allowlistedPortalUrl(approve, hosts)?.hostname).toBe(host)
          expect(
            allowlistedPortalUrl(`https://evil.${host}/ManageAppConnections/Approve`, hosts),
          ).toBeNull()
          expect(
            allowlistedPortalUrl(`https://not${host}/ManageAppConnections/Approve`, hosts),
          ).toBeNull()
          expect(allowlistedHttpsUrl(`https://${host}.other/`, hosts)).toBeNull()
          expect(
            allowlistedPortalUrl(`https://${host}.other/ManageAppConnections/Approve`, hosts),
          ).toBeNull()
        }
      }
    }
  })

  it('rejects the other https shapes the allowlist already names', () => {
    const hosts = ['api.qa.eu.noah-es.com']
    expect(allowlistedHttpsUrl('not a url', hosts)).toBeNull()
    expect(allowlistedHttpsUrl('http://api.qa.eu.noah-es.com/', hosts)).toBeNull()
    expect(allowlistedHttpsUrl('https://user@api.qa.eu.noah-es.com/', hosts)).toBeNull()
    expect(allowlistedHttpsUrl('https://:secret@api.qa.eu.noah-es.com/', hosts)).toBeNull()
    expect(allowlistedHttpsUrl('https://api.qa.eu.noah-es.com:8443/', hosts)).toBeNull()
    expect(allowlistedHttpsUrl('https://api.qa.eu.noah-es.com/', [])).toBeNull()
    expect(allowlistedPortalUrl('https://api.qa.eu.noah-es.com/other', hosts)).toBeNull()
    expect(
      allowlistedPortalUrl('http://api.qa.eu.noah-es.com/ManageAppConnections/Approve', hosts),
    ).toBeNull()
    expect(resolveNoahEsTarget('').name).toBe('')
    expect(resolveNoahEsTarget('eu').eventSubscriptions).toBe(false)
  })
})

describe('US eventSubscriptions comment', () => {
  it('waits on Mark and keeps the US flag false', () => {
    expect(source).not.toContain("pending HIMSA's written confirmation")
    expect(source).not.toContain('until HIMSA confirms')
    expect(source).toContain('BH-A4 closed on 2026-10-15')
    expect(source).toContain('until Mark decides (M2)')
    expect(source).toContain('The US portal is published')
    expect(source).toContain('IdP hosts are not a browser redirect allowlist')
    const us = source.slice(source.indexOf('us: {'), source.indexOf('function httpsHost'))
    expect(us).toContain('eventSubscriptions: false')
    expect(us).not.toContain('eventSubscriptions: true')
    expect(resolveNoahEsTarget('us').eventSubscriptions).toBe(false)
    expect(resolveNoahEsTarget('qa').eventSubscriptions).toBe(true)
  })

  it('rejects a token host that is not a usable https URL', () => {
    const real = globalThis.URL
    const install = (mode: 'throw' | 'http') => {
      const wrapped = function URL(this: unknown, input: string | URL, base?: string | URL) {
        if (typeof input === 'string' && input.includes('://idp-')) {
          if (mode === 'throw') throw new TypeError('bad')
          return new real('http://example.test/token')
        }
        return new real(input, base)
      } as unknown as typeof globalThis.URL
      globalThis.URL = wrapped
    }
    try {
      install('throw')
      expect(resolveNoahEsTarget('qa')).toMatchObject({ name: '', tokenHosts: [], apiHosts: [] })
      install('http')
      expect(resolveNoahEsTarget('us')).toMatchObject({ name: '', eventSubscriptions: false })
    } finally {
      globalThis.URL = real
    }
  })
})
