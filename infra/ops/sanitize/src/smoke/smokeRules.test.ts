import { describe, expect, it } from 'vitest'
import {
  assertDobShape,
  assertFakeValue,
  assertRewrittenDomain,
  assertStoredZip3,
  sameStoredJson,
} from './smokeRules.js'

describe('smoke rules', () => {
  it('rejects a DOB that is not the first of a month and a five-digit ZIP', () => {
    expect(() => assertDobShape('1936-01-01', '2026-03-15')).not.toThrow()
    expect(() => assertDobShape('1936-03-20', '2026-03-15')).toThrow(/date_of_birth/)
    expect(() => assertStoredZip3('000', 100)).not.toThrow()
    expect(() => assertStoredZip3('100', 100)).toThrow(/postal_code/)
    expect(() => assertStoredZip3('10001', 1_000_000)).toThrow(/postal_code/)
  })

  it('treats reordered json as the same stored value', () => {
    expect(sameStoredJson('{"b":1,"a":2}', '{"a":2,"b":1}')).toBe(true)
    expect(sameStoredJson('1.0', '1')).toBe(true)
    expect(sameStoredJson('{"a":1}', '{"a":2}')).toBe(false)
    expect(sameStoredJson('kept', 'changed')).toBe(false)
  })

  it('requires the fake shape and a rewritten auth domain', () => {
    expect(() => assertFakeValue('phone', '+15555557019')).not.toThrow()
    expect(() => assertFakeValue('phone', '555-0100')).toThrow(/phone/)
    expect(() =>
      assertRewrittenDomain('a32779b9e0447cc62a285fe8.example.com', 'cognito_native', 0, 0),
    ).not.toThrow()
    expect(() => assertRewrittenDomain('clinic.example.org', 'oidc', 1, 1)).toThrow(/auth_domain/)
  })
})
