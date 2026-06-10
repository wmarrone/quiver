import { describe, expect, it } from 'vitest'
import { isImpersonationOnlyAuthDomain } from '../reservedAuthDomains.js'

describe('isImpersonationOnlyAuthDomain', () => {
  it('returns true for example.com subdomains', () => {
    expect(isImpersonationOnlyAuthDomain('acme.example.com')).toBe(true)
    expect(isImpersonationOnlyAuthDomain('my-clinic.example.com')).toBe(true)
  })

  it('returns false for apex example.com', () => {
    expect(isImpersonationOnlyAuthDomain('example.com')).toBe(false)
  })

  it('returns false for other domains', () => {
    expect(isImpersonationOnlyAuthDomain('foo.test')).toBe(false)
    expect(isImpersonationOnlyAuthDomain('acme.com')).toBe(false)
  })

  it('normalizes case and trims', () => {
    expect(isImpersonationOnlyAuthDomain('  Acme.Example.COM ')).toBe(true)
  })
})
