import { describe, expect, it } from 'vitest'
import { parsePatchOrgRelationshipBody } from '../../schemas/orgRelationships'

describe('parsePatchOrgRelationshipBody', () => {
  it('accepts isHipaaBa', () => {
    const r = parsePatchOrgRelationshipBody({ isHipaaBa: true })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual({ isHipaaBa: true })
  })

  it('accepts metadata null', () => {
    const r = parsePatchOrgRelationshipBody({ metadata: null })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.metadata).toBeNull()
  })

  it('rejects empty patch', () => {
    const r = parsePatchOrgRelationshipBody({})
    expect(r.ok).toBe(false)
  })
})
