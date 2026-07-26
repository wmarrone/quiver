export interface EquipmentConditionDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Condition vocabulary for `equipment.condition`.
 * DB stores `code`; API/UI use `key`.
 */
export const EQUIPMENT_CONDITIONS: readonly EquipmentConditionDefinition[] = [
  {
    code: 1,
    key: 'new',
    name: 'New',
    description: 'New / unused condition.',
  },
  {
    code: 2,
    key: 'good',
    name: 'Good',
    description: 'Good working condition.',
  },
  {
    code: 3,
    key: 'fair',
    name: 'Fair',
    description: 'Fair / serviceable condition.',
  },
  {
    code: 4,
    key: 'poor',
    name: 'Poor',
    description: 'Poor condition; may need replacement.',
  },
] as const

export type EquipmentConditionKey = (typeof EQUIPMENT_CONDITIONS)[number]['key']

export const EQUIPMENT_CONDITION_BY_CODE: ReadonlyMap<number, EquipmentConditionDefinition> =
  new Map(EQUIPMENT_CONDITIONS.map((t) => [t.code, t]))

export const EQUIPMENT_CONDITION_BY_KEY: ReadonlyMap<string, EquipmentConditionDefinition> =
  new Map(EQUIPMENT_CONDITIONS.map((t) => [t.key, t]))

export function isEquipmentConditionKey(value: string): value is EquipmentConditionKey {
  return EQUIPMENT_CONDITION_BY_KEY.has(value)
}
