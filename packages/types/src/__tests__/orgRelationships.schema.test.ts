import { describe, expect, it } from 'vitest'
import {
  createOrgRelationshipRequestSchema,
  orgRelationshipListQuerySchema,
} from '../schemas/orgRelationships.js'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'

const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

describe('createOrgRelationshipRequestSchema', () => {
  it('rejects stakeholder edge with isHipaaBa true', () => {
    const r = createOrgRelationshipRequestSchema.safeParse({
      sourceOrgSlug: 'src1',
      targetOrgSlug: 'tgt1',
      context: stakeholder,
      isHipaaBa: true,
    })
    expect(r.success).toBe(false)
  })

  it('accepts stakeholder edge without isHipaaBa', () => {
    const r = createOrgRelationshipRequestSchema.safeParse({
      sourceOrgSlug: 'src1',
      targetOrgSlug: 'tgt1',
      context: stakeholder,
    })
    expect(r.success).toBe(true)
  })

  it('rejects numeric sourceOrgId / targetOrgId (slug-only R13)', () => {
    const r = createOrgRelationshipRequestSchema.safeParse({
      sourceOrgId: 1,
      targetOrgId: 2,
      context: stakeholder,
    })
    expect(r.success).toBe(false)
  })
})

describe('orgRelationshipListQuerySchema', () => {
  it('normalizes includeDeactivated from string', () => {
    const r = orgRelationshipListQuerySchema.safeParse({ includeDeactivated: 'true' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.includeDeactivated).toBe(true)
    }
  })

  it('omits includeDeactivated when absent and parses org slugs', () => {
    const r = orgRelationshipListQuerySchema.safeParse({ sourceOrgSlug: 'OrgOne' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.includeDeactivated).toBeUndefined()
      expect(r.data.sourceOrgSlug).toBe('orgone')
    }
  })
})
