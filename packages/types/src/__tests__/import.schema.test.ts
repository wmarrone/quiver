import { describe, expect, it } from 'vitest'
import {
  equipmentImportRowSchema,
  locationImportRequestSchema,
  locationImportRowSchema,
  splitLocationRefs,
} from '../schemas/import.js'

describe('locationImportRowSchema', () => {
  it('accepts a minimal physical location row', () => {
    const r = locationImportRowSchema.safeParse({
      name: 'Main Clinic',
      type: 'physical',
      state: 'OH',
      postalCode: '43215',
    })
    expect(r.success).toBe(true)
  })

  it('rejects missing name', () => {
    const r = locationImportRowSchema.safeParse({ type: 'physical' })
    expect(r.success).toBe(false)
  })
})

describe('equipmentImportRowSchema', () => {
  it('accepts audiology row with dollar purchaseCost', () => {
    const r = equipmentImportRowSchema.safeParse({
      category: 'audiology',
      equipmentType: 'audiometer',
      purchaseCost: '$1,234.56',
      locations: 'L1; Main Clinic',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.purchaseCost).toBe('$1,234.56')
    }
  })

  it('rejects calibration on business equipment', () => {
    const r = equipmentImportRowSchema.safeParse({
      category: 'business',
      equipmentType: 'laptop',
      calibrationDate: '2024-01-01',
    })
    expect(r.success).toBe(false)
  })
})

describe('locationImportRequestSchema', () => {
  it('requires actions when not dryRun', () => {
    const r = locationImportRequestSchema.safeParse({
      dryRun: false,
      rows: [{ name: 'A', type: 'physical' }],
    })
    expect(r.success).toBe(false)
  })
})

describe('splitLocationRefs', () => {
  it('splits on comma or semicolon', () => {
    expect(splitLocationRefs('L1, Main; Hub')).toEqual(['L1', 'Main', 'Hub'])
  })
})
