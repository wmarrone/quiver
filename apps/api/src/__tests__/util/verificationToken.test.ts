import { describe, expect, it } from 'vitest'
import { newAuthDomainDnsVerificationValue } from '../../util/verificationToken'

describe('newAuthDomainDnsVerificationValue', () => {
  it('emits quiver-verify= plus 32 base32 chars', () => {
    const v = newAuthDomainDnsVerificationValue()
    expect(v.startsWith('quiver-verify=')).toBe(true)
    const b32 = v.slice('quiver-verify='.length)
    expect(b32).toMatch(/^[A-Z2-7]{32}$/)
  })
})
