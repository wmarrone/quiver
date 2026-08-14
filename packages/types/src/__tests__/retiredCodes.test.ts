import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_CODE } from '../orgTypes.js'
import { RELATIONSHIP_CONTEXT_BY_CODE } from '../relationshipContexts.js'
import { orgTypeField, relationshipContextField } from '../schemas/_fields.js'

describe('retired org-type and relationship-context codes', () => {
  it('does not catalog buying_group (4) or franchisor (6)', () => {
    expect(ORG_TYPE_BY_CODE.has(4)).toBe(false)
    expect(ORG_TYPE_BY_CODE.has(6)).toBe(false)
  })

  it('does not catalog franchise (1) or buying_group (3) contexts', () => {
    expect(RELATIONSHIP_CONTEXT_BY_CODE.has(1)).toBe(false)
    expect(RELATIONSHIP_CONTEXT_BY_CODE.has(3)).toBe(false)
  })

  it('orgTypeField rejects retired type codes', () => {
    expect(orgTypeField.safeParse(4).success).toBe(false)
    expect(orgTypeField.safeParse(6).success).toBe(false)
  })

  it('relationshipContextField rejects retired context codes', () => {
    expect(relationshipContextField.safeParse(1).success).toBe(false)
    expect(relationshipContextField.safeParse(3).success).toBe(false)
  })
})
