import { createHmac } from 'node:crypto'
import { isImpersonationOnlyAuthDomain } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import type { Digest } from './fakeFormats.js'
import {
  lookupEmailOrgDomain,
  rewriteAuthDomainRows,
  rewrittenAuthDomain,
  scrubEmailOrgDomain,
} from './rewriteAuthDomain.js'

const pepper = 'appendix-test-pepper'

function realHex(pepperText: string, parts: readonly string[]): string {
  return createHmac('sha256', Buffer.from(pepperText, 'utf8'))
    .update(parts.join('\u0000'), 'utf8')
    .digest('hex')
}

describe('auth-domain rewrite (Appendix A.4)', () => {
  it('rewrites a non-Platform domain and leaves Platform rows untouched', () => {
    const rows = rewriteAuthDomainRows(pepper, [
      {
        id: 'platform',
        orgType: 0,
        domain: 'platform.example.org',
        providerType: 'cognito_native',
        allowJitProvisioning: 0,
        emailOtpLoginEnabled: 0,
      },
      {
        id: 'clinic',
        orgType: 1,
        domain: 'clinic.example.org',
        providerType: 'oidc',
        allowJitProvisioning: 1,
        emailOtpLoginEnabled: 1,
      },
    ])
    expect(rows.map((row) => row.id)).toEqual(['clinic'])
    expect(rows[0]).toEqual({
      id: 'clinic',
      domain: 'a32779b9e0447cc62a285fe8.example.com',
      providerType: 'cognito_native',
      allowJitProvisioning: 0,
      emailOtpLoginEnabled: 0,
    })
    expect(isImpersonationOnlyAuthDomain(rows[0]?.domain ?? '')).toBe(true)
    expect(rewrittenAuthDomain(pepper, 'clinic.example.org')).toBe(
      'a32779b9e0447cc62a285fe8.example.com',
    )
  })

  it('retries when the counter-less domain is still in the table', () => {
    const digest: Digest = (key, parts) => {
      if (parts.length === 3) return 'a'.repeat(64)
      return realHex(key, parts)
    }
    const rows = rewriteAuthDomainRows(
      pepper,
      [
        {
          id: 'platform',
          orgType: 0,
          domain: 'aaaaaaaaaaaaaaaaaaaaaaaa.example.com',
          providerType: 'cognito_native',
          allowJitProvisioning: 0,
          emailOtpLoginEnabled: 0,
        },
        {
          id: 'clinic',
          orgType: 1,
          domain: 'clinic.example.org',
          providerType: 'oidc',
          allowJitProvisioning: 1,
          emailOtpLoginEnabled: 1,
        },
      ],
      digest,
    )
    expect(rows).toEqual([
      {
        id: 'clinic',
        domain: 'a4e3b8fa3df5ea5ecb5a41cf.example.com',
        providerType: 'cognito_native',
        allowJitProvisioning: 0,
        emailOtpLoginEnabled: 0,
      },
    ])
    expect(isImpersonationOnlyAuthDomain('a4e3b8fa3df5ea5ecb5a41cf.example.com')).toBe(true)
  })

  it('looks up one active domain and treats every other case as example.invalid', () => {
    const host = 'a32779b9e0447cc62a285fe8.example.com'
    expect(lookupEmailOrgDomain(1, [{ domain: host, deactivatedAt: null }])).toBe(host)
    expect(
      lookupEmailOrgDomain(1, [
        { domain: host, deactivatedAt: null },
        { domain: 'old.example.org', deactivatedAt: '2024-01-01' },
      ]),
    ).toBe(host)
    expect(lookupEmailOrgDomain(1, [])).toBe('example.invalid')
    expect(
      lookupEmailOrgDomain(1, [
        { domain: host, deactivatedAt: null },
        { domain: 'other.example.org', deactivatedAt: null },
      ]),
    ).toBe('example.invalid')
    expect(lookupEmailOrgDomain(0, [{ domain: host, deactivatedAt: null }])).toBe('example.invalid')
    expect(() =>
      scrubEmailOrgDomain({
        pepper,
        email: 'staff@clinic.example.org',
        orgType: 1,
        authDomains: [{ domain: host, deactivatedAt: null }],
        maxLength: 10,
      }),
    ).toThrow(/CHARACTER_MAXIMUM_LENGTH/)
  })
})
