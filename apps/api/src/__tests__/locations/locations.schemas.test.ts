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

  it('accepts openedOn on create and patch', () => {
    const create = parseBody(
      { name: 'HQ', type: 'physical', openedOn: '2024-09-01' },
      createLocationRequestSchema,
      { baseLegacyKeys: locationCreateBodyLegacyKeys },
    )
    expect(create.ok).toBe(true)
    if (create.ok) {
      expect(create.value.openedOn).toBe('2024-09-01')
    }

    const patch = parseBody({ openedOn: null }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(patch.ok).toBe(true)
  })
})
