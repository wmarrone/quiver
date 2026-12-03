import { describe, expect, it } from 'vitest'
import { auditDomain, hostDomain } from './polymorphic.js'

describe('polymorphic codebooks', () => {
  it('maps host codes and sends unknown audit types to audit_unlisted', () => {
    expect(hostDomain('document_host', 1)).toBe('org')
    expect(hostDomain('document_host', 6)).toBe('user')
    expect(hostDomain('external_credential_host', 6)).toBe('vendor')
    expect(() => hostDomain('other', 1)).toThrow(/unknown host codebook other/)
    expect(() => hostDomain('document_host', 9)).toThrow(/unknown host_type 9 on document_host/)
    expect(auditDomain('organization')).toBe('org')
    expect(auditDomain('staff_license')).toBe('staff_license')
    expect(auditDomain('staff_profile')).toBe('staff_profile')
    expect(auditDomain('made_up_type')).toBe('audit_unlisted')
  })
})
