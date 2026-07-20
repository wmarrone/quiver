import { describe, expect, it } from 'vitest'
import { createEquipmentRequestSchema, patchEquipmentRequestSchema } from '@quiver/types'
import { parseBody, equipmentCreateBodyLegacyKeys } from '../../util/zodBody'

describe('equipment schema parseBody', () => {
  it('rejects orgId on create', () => {
    const r = parseBody(
      { category: 'audiology', equipmentType: 'audiometer', orgId: 1 },
      createEquipmentRequestSchema,
      { baseLegacyKeys: equipmentCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toMatch(/orgId/i)
    }
  })

  it('accepts valid create body', () => {
    const r = parseBody(
      {
        category: 'business',
        equipmentType: 'laptop',
        make: 'Apple',
        isSpare: false,
        locationSlugs: [],
      },
      createEquipmentRequestSchema,
      { baseLegacyKeys: equipmentCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(true)
  })

  it('rejects empty patch', () => {
    const r = parseBody({}, patchEquipmentRequestSchema)
    expect(r.ok).toBe(false)
  })
})
