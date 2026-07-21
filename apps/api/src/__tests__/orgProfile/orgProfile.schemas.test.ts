import { patchOrgProfileRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { orgProfilePatchBodyLegacyKeys, parseBody } from '../../util/zodBody'

describe('org-profile request schemas via parseBody', () => {
  it('rejects orgId on patch with friendly message', () => {
    const r = parseBody({ taxId: '12-3456789', orgId: 9 }, patchOrgProfileRequestSchema, {
      baseLegacyKeys: orgProfilePatchBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toMatch(/orgId cannot be changed/i)
    }
  })

  it('accepts a valid patch body', () => {
    const r = parseBody(
      {
        legalNames: ['Acme LLC'],
        entityStructure: 'llc',
        yearFounded: 2015,
      },
      patchOrgProfileRequestSchema,
      { baseLegacyKeys: orgProfilePatchBodyLegacyKeys },
    )
    expect(r.ok).toBe(true)
  })
})
