import { describe, expect, it } from 'vitest'
import { d, h } from './hmac.js'

const pepper = 'appendix-test-pepper'

describe('hmac', () => {
  it('reproduces the Appendix A slug, domain, and email digests', () => {
    expect(h(pepper, ['auth_domain', 'slug', 'abcdefghijklmnopqrstuvwx'], 24)).toBe(
      '95c405b0967757595f051ee3',
    )
    expect(h(pepper, ['auth_domain', 'domain', 'clinic.example.org'], 24)).toBe(
      'a32779b9e0447cc62a285fe8',
    )
    expect(h(pepper, ['user', 'email', 'staff@clinic.example.org'], 16)).toBe('5756b1181cfb688f')
  })

  it('zero-pads d(k)', () => {
    const value = d(pepper, ['cdr_patient', 'phone', '555'], 4)
    expect(value).toMatch(/^\d{4}$/)
  })
})
