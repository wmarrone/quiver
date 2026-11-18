import { describe, expect, it } from 'vitest'
import { DEFAULT_INPUTS } from '../../services/archimedes/defaults'
import { createUnitSchema, patchUnitSchema } from '../vcpPlanController'

describe('vcp plan unit Zod schemas', () => {
  it('accepts operatingUnitId on create', () => {
    const parsed = createUnitSchema.safeParse({
      label: 'Midwest',
      targetOrgId: 42,
      operatingUnitId: 7,
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.operatingUnitId).toBe(7)
      expect(parsed.data.targetOrgId).toBe(42)
    }
  })

  it('accepts operatingUnitId on patch (including null clear)', () => {
    const parsed = patchUnitSchema.safeParse({
      targetOrgId: 42,
      locationId: null,
      operatingUnitId: 9,
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.operatingUnitId).toBe(9)
      expect(parsed.data.locationId).toBeNull()
    }
  })

  it('rejects tagSlug as a plan-unit binding', () => {
    // Tags are filter-only and must never bind a plan unit (overlap would double-count).
    const parsed = createUnitSchema.safeParse({
      label: 'X',
      targetOrgId: 1,
      tagSlug: 'ohio',
    })
    expect(parsed.success).toBe(false)
  })

  it('strips pulledKeys and rejects an unknown key', () => {
    const stripped = patchUnitSchema.safeParse({
      model: { base: DEFAULT_INPUTS, pulledKeys: ['atp'] },
    })
    expect(stripped.success).toBe(true)
    if (stripped.success) expect(stripped.data.model).not.toHaveProperty('pulledKeys')

    const unknown = patchUnitSchema.safeParse({
      model: { base: DEFAULT_INPUTS, pulledKeys: ['not-a-lever'] },
    })
    expect(unknown.success).toBe(false)
  })

  it('rejects unknown keys under strict()', () => {
    const parsed = createUnitSchema.safeParse({
      label: 'X',
      unexpectedField: true,
    })
    expect(parsed.success).toBe(false)
  })
})
