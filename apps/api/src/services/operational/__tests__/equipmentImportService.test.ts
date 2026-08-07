import { describe, expect, it } from 'vitest'
import type { EquipmentImportRow } from '@quiver/types'
import {
  collectEquipmentProvidedKeys,
  normalizeEquipmentImportRow,
} from '../equipmentImportService'

function baseRow(over: Partial<EquipmentImportRow> = {}): EquipmentImportRow {
  return {
    category: 'audiology',
    equipmentType: 'audiometer',
    ...over,
  }
}

describe('collectEquipmentProvidedKeys', () => {
  it('marks only non-null optional cells as provided', () => {
    const keys = collectEquipmentProvidedKeys(
      baseRow({
        make: 'Interacoustics',
        purchaseCost: '$100.00',
        isSpare: false,
        locations: null,
      }),
    )
    expect(keys.has('category')).toBe(true)
    expect(keys.has('equipmentType')).toBe(true)
    expect(keys.has('make')).toBe(true)
    expect(keys.has('purchaseCost')).toBe(true)
    expect(keys.has('isSpare')).toBe(true)
    expect(keys.has('locations')).toBe(false)
    expect(keys.has('model')).toBe(false)
  })
})

describe('normalizeEquipmentImportRow', () => {
  it('converts dollar money to cents and tracks changedFields', () => {
    const { normalized, changedFields, issues } = normalizeEquipmentImportRow(
      baseRow({
        make: '  Acme   Corp ',
        purchaseCost: '$1,234.56',
        serialNumber: ' SN-1 ',
      }),
    )
    expect(issues).toEqual([])
    expect(normalized).not.toBeNull()
    expect(normalized!.purchaseCostCents).toBe('123456')
    expect(normalized!.make).toBe('Acme Corp')
    expect(normalized!.serialNumber).toBe('SN-1')
    expect(normalized!.providedKeys.has('purchaseCost')).toBe(true)
    expect(normalized!.providedKeys.has('locations')).toBe(false)

    const byField = Object.fromEntries(changedFields.map((c) => [c.field, c]))
    expect(byField.purchaseCost?.normalized).toBe('123456')
    expect(byField.make?.normalized).toBe('Acme Corp')
  })

  it('defaults isSpare to false when omitted but does not mark provided', () => {
    const { normalized } = normalizeEquipmentImportRow(baseRow())
    expect(normalized!.isSpare).toBe(false)
    expect(normalized!.providedKeys.has('isSpare')).toBe(false)
  })

  it('splits locations and marks locations provided when non-empty', () => {
    const { normalized, changedFields } = normalizeEquipmentImportRow(
      baseRow({ locations: 'L1; Main Clinic' }),
    )
    expect(normalized!.locationRefs).toEqual(['L1', 'Main Clinic'])
    expect(normalized!.providedKeys.has('locations')).toBe(true)
    expect(changedFields.some((c) => c.field === 'locations')).toBe(true)
  })
})

describe('update patch semantics (providedKeys contract)', () => {
  it('omitted optional fields are absent from providedKeys so update must skip them', () => {
    const { normalized } = normalizeEquipmentImportRow(
      baseRow({
        serialNumber: 'ABC',
        // make/model/money/locations omitted
      }),
    )
    const pk = normalized!.providedKeys
    expect(pk.has('serialNumber')).toBe(true)
    expect(pk.has('make')).toBe(false)
    expect(pk.has('model')).toBe(false)
    expect(pk.has('purchaseCost')).toBe(false)
    expect(pk.has('locations')).toBe(false)
    expect(pk.has('isSpare')).toBe(false)
  })
})
