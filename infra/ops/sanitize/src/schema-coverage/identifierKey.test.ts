import { describe, expect, it } from 'vitest'
import { identifierKey } from './identifierKey.js'

describe('identifierKey', () => {
  it('matches a row-shaped key and skips a label', () => {
    expect(identifierKey('id')).toBe(true)
    expect(identifierKey('slug')).toBe(true)
    expect(identifierKey('scopeKey')).toBe(true)
    expect(identifierKey('termQuestionIds')).toBe(true)
    expect(identifierKey('member_slugs')).toBe(true)
    expect(identifierKey('org_id')).toBe(true)
    expect(identifierKey('locationSlug')).toBe(true)
    expect(identifierKey('documentKey')).toBe(false)
    expect(identifierKey('name')).toBe(false)
    expect(identifierKey('')).toBe(false)
  })
})
