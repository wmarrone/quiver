import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { h } from '../hmac.js'
import type { Digest } from './fakeFormats.js'
import { renderFake } from './fakeFormats.js'
import { fitToMaxLength, resolveCollision } from './scrubFake.js'

export const EXAMPLE_INVALID_HOST = 'example.invalid'

export interface EmailDomainRow {
  domain: string
  deactivatedAt: Date | string | null
}

export interface AuthDomainSourceRow {
  id: string
  orgType: number
  domain: string
  providerType: string
  allowJitProvisioning: number | boolean
  emailOtpLoginEnabled: number | boolean
}

export interface AuthDomainRewrittenRow {
  id: string
  domain: string
  providerType: 'cognito_native'
  allowJitProvisioning: 0
  emailOtpLoginEnabled: 0
}

export function lookupEmailOrgDomain(orgType: number, rows: readonly EmailDomainRow[]): string {
  if (orgType === PLATFORM_ORG_TYPE_CODE) return EXAMPLE_INVALID_HOST
  const active = rows.filter((row) => row.deactivatedAt == null)
  if (active.length !== 1) return EXAMPLE_INVALID_HOST
  return active[0].domain
}

function domainBody(
  pepper: string,
  oldDomain: string,
  counter: number | undefined,
  digest: Digest | undefined,
): string {
  const parts = ['auth_domain', 'domain', oldDomain]
  if (counter !== undefined) parts.push(String(counter))
  if (digest) return digest(pepper, parts).slice(0, 24)
  return h(pepper, parts, 24)
}

export function rewrittenAuthDomain(
  pepper: string,
  oldDomain: string,
  counter?: number,
  digest?: Digest,
): string {
  return `${domainBody(pepper, oldDomain, counter, digest)}.example.com`
}

export function rewriteAuthDomainRows(
  pepper: string,
  rows: readonly AuthDomainSourceRow[],
  digest?: Digest,
): AuthDomainRewrittenRow[] {
  const remaining = new Set(rows.map((row) => row.domain))
  const rewritten: AuthDomainRewrittenRow[] = []
  for (const row of rows) {
    if (row.orgType === PLATFORM_ORG_TYPE_CODE) continue
    remaining.delete(row.domain)
    const domain = resolveCollision(
      (counter) => rewrittenAuthDomain(pepper, row.domain, counter, digest),
      (candidate) => remaining.has(candidate),
    )
    remaining.add(domain)
    rewritten.push({
      id: row.id,
      domain,
      providerType: 'cognito_native',
      allowJitProvisioning: 0,
      emailOtpLoginEnabled: 0,
    })
  }
  return rewritten
}

export function scrubEmailOrgDomain(input: {
  pepper: string
  email: string | null
  orgType: number
  authDomains: readonly EmailDomainRow[]
  maxLength?: number | null
  digest?: Digest
}): string | null {
  if (input.email == null) return null
  if (input.email === '') return ''
  const rendered = renderFake({
    format: 'email_org_domain',
    pepper: input.pepper,
    table: 'user',
    column: 'email',
    value: input.email,
    emailDomain: lookupEmailOrgDomain(input.orgType, input.authDomains),
    maxLength: input.maxLength,
    digest: input.digest,
  })
  return fitToMaxLength(rendered, input.maxLength)
}
