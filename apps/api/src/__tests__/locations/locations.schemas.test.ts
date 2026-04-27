import { createLocationRequestSchema, patchLocationRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  locationCreateBodyLegacyKeys,
  locationPatchBodyLegacyKeys,
  parseBody,
} from '../../util/zodBody'

describe('location request schemas', () => {
  it('createLocationRequestSchema accepts physical', () => {
    const r = parseBody({ name: 'HQ', type: 'physical' }, createLocationRequestSchema, {
      baseLegacyKeys: locationCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.type).toBe('physical')
      expect(r.value.country).toBe('US')
    }
  })

  it('createLocationRequestSchema rejects invalid type', () => {
    const r = parseBody({ name: 'HQ', type: 'warehouse' }, createLocationRequestSchema, {
      baseLegacyKeys: locationCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })

  it('createLocationRequestSchema rejects orgId', () => {
    const r = parseBody({ name: 'HQ', type: 'virtual', orgId: 9 }, createLocationRequestSchema, {
      baseLegacyKeys: locationCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })

  it('parsePatchLocationBody rejects org_id on patch', () => {
    const r = parseBody({ org_id: 1, name: 'N' }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })
})
