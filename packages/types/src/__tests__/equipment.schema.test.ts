import { describe, expect, it } from 'vitest'
import { createEquipmentRequestSchema, patchEquipmentRequestSchema } from '../schemas/equipment.js'

describe('equipment schemas', () => {
  it('accepts valid audiology create body', () => {
    const r = createEquipmentRequestSchema.safeParse({
      category: 'audiology',
      equipmentType: 'audiometer',
      make: 'Interacoustics',
      calibrationDate: '2024-01-15',
      locationSlugs: ['abc123'],
    })
    expect(r.success).toBe(true)
  })

  it('rejects business type for audiology category', () => {
    const r = createEquipmentRequestSchema.safeParse({
      category: 'audiology',
      equipmentType: 'laptop',
    })
    expect(r.success).toBe(false)
  })

  it('rejects calibration fields for business category', () => {
    const r = createEquipmentRequestSchema.safeParse({
      category: 'business',
      equipmentType: 'laptop',
      calibrationDate: '2024-01-15',
    })
    expect(r.success).toBe(false)
  })

  it('rejects empty patch', () => {
    const r = patchEquipmentRequestSchema.safeParse({})
    expect(r.success).toBe(false)
  })

  it('rejects orgId on create', () => {
    const r = createEquipmentRequestSchema.safeParse({
      category: 'business',
      equipmentType: 'pc',
      orgId: 1,
    })
    expect(r.success).toBe(false)
  })
})
