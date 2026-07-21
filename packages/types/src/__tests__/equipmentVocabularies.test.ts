import { describe, expect, it } from 'vitest'
import {
  AUDIOLOGY_EQUIPMENT_TYPES,
  AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE,
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPES,
  BUSINESS_EQUIPMENT_TYPE_BY_CODE,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_BY_CODE,
  EQUIPMENT_CATEGORY_BY_KEY,
  EQUIPMENT_CONDITIONS,
  EQUIPMENT_CONDITION_BY_CODE,
  EQUIPMENT_CONDITION_BY_KEY,
  isAudiologyEquipmentTypeKey,
  isBusinessEquipmentTypeKey,
  isEquipmentCategoryKey,
  isEquipmentConditionKey,
} from '../index.js'

describe('equipment vocabularies', () => {
  it('categories are audiology and business', () => {
    expect(EQUIPMENT_CATEGORIES.map((t) => t.key)).toEqual(['audiology', 'business'])
    expect(EQUIPMENT_CATEGORY_BY_CODE.get(1)?.key).toBe('audiology')
    expect(EQUIPMENT_CATEGORY_BY_KEY.get('business')?.code).toBe(2)
    expect(isEquipmentCategoryKey('audiology')).toBe(true)
    expect(isEquipmentCategoryKey('oem')).toBe(false)
  })

  it('audiology types round-trip by code and key', () => {
    expect(AUDIOLOGY_EQUIPMENT_TYPES).toHaveLength(10)
    for (const t of AUDIOLOGY_EQUIPMENT_TYPES) {
      expect(AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isAudiologyEquipmentTypeKey(t.key)).toBe(true)
    }
    expect(isAudiologyEquipmentTypeKey('laptop')).toBe(false)
  })

  it('business types round-trip by code and key', () => {
    expect(BUSINESS_EQUIPMENT_TYPES).toHaveLength(12)
    for (const t of BUSINESS_EQUIPMENT_TYPES) {
      expect(BUSINESS_EQUIPMENT_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isBusinessEquipmentTypeKey(t.key)).toBe(true)
    }
    expect(isBusinessEquipmentTypeKey('audiometer')).toBe(false)
  })

  it('conditions are new/good/fair/poor', () => {
    expect(EQUIPMENT_CONDITIONS.map((t) => t.key)).toEqual(['new', 'good', 'fair', 'poor'])
    expect(EQUIPMENT_CONDITION_BY_CODE.get(2)?.key).toBe('good')
    expect(EQUIPMENT_CONDITION_BY_KEY.get('poor')?.code).toBe(4)
    expect(isEquipmentConditionKey('fair')).toBe(true)
    expect(isEquipmentConditionKey('excellent')).toBe(false)
  })
})
