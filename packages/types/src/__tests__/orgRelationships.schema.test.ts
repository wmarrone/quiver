import { describe, expect, it } from 'vitest'
import { createOrgRelationshipRequestSchema } from '../schemas/orgRelationships.js'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'

const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

describe('createOrgRelationshipRequestSchema', () => {
  it('rejects stakeholder edge with isHipaaBa true', () => {
    const r = createOrgRelationshipRequestSchema.safeParse({
      sourceOrgId: 1,
      targetOrgId: 2,
      context: stakeholder,
      isHipaaBa: true,
    })
    expect(r.success).toBe(false)
  })

  it('accepts stakeholder edge without isHipaaBa', () => {
    const r = createOrgRelationshipRequestSchema.safeParse({
      sourceOrgId: 1,
      targetOrgId: 2,
      context: stakeholder,
    })
    expect(r.success).toBe(true)
  })
})
