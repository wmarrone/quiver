import { orgRelationshipListQuerySchema, patchOrgRelationshipRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { parseBody, parseQuery } from '../../util/zodBody'

describe('parsePatchOrgRelationshipBody', () => {
  it('accepts isHipaaBa', () => {
    const r = parseBody({ isHipaaBa: true }, patchOrgRelationshipRequestSchema)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ isHipaaBa: true })
    }
  })

  it('accepts metadata null', () => {
    const r = parseBody({ metadata: null }, patchOrgRelationshipRequestSchema)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.metadata).toBeNull()
    }
  })

  it('rejects empty patch', () => {
    const r = parseBody({}, patchOrgRelationshipRequestSchema)
    expect(r.ok).toBe(false)
  })
})

describe('orgRelationshipListQuerySchema', () => {
  it('parses sourceOrgSlug and targetOrgSlug', () => {
    const r = parseQuery({ sourceOrgSlug: 'acmenet' }, orgRelationshipListQuerySchema)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ sourceOrgSlug: 'acmenet' })
    }
  })
})
