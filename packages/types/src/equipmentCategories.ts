export interface EquipmentCategoryDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Discriminator for the single `equipment` table (audiology vs business).
 * DB stores `code`; API/UI use `key`.
 */
export const EQUIPMENT_CATEGORIES: readonly EquipmentCategoryDefinition[] = [
  {
    code: 1,
    key: 'audiology',
    name: 'Audiology',
    description: 'Clinical audiology equipment (booths, audiometers, etc.).',
  },
  {
    code: 2,
    key: 'business',
    name: 'Business',
    description: 'Business / IT equipment (PCs, printers, phones, etc.).',
  },
] as const

export type EquipmentCategoryKey = (typeof EQUIPMENT_CATEGORIES)[number]['key']

export const EQUIPMENT_CATEGORY_BY_CODE: ReadonlyMap<number, EquipmentCategoryDefinition> = new Map(
  EQUIPMENT_CATEGORIES.map((t) => [t.code, t]),
)

export const EQUIPMENT_CATEGORY_BY_KEY: ReadonlyMap<string, EquipmentCategoryDefinition> = new Map(
  EQUIPMENT_CATEGORIES.map((t) => [t.key, t]),
)

export function isEquipmentCategoryKey(value: string): value is EquipmentCategoryKey {
  return EQUIPMENT_CATEGORY_BY_KEY.has(value)
}
