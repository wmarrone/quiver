export interface BusinessEquipmentTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Equipment type vocabulary when `equipment.category` is business.
 * Codes are independent of audiology equipment types. DB stores `code`; API/UI use `key`.
 */
export const BUSINESS_EQUIPMENT_TYPES: readonly BusinessEquipmentTypeDefinition[] = [
  {
    code: 1,
    key: 'pc',
    name: 'PC',
    description: 'Desktop computer.',
  },
  {
    code: 2,
    key: 'laptop',
    name: 'Laptop',
    description: 'Laptop computer.',
  },
  {
    code: 3,
    key: 'printer',
    name: 'Printer',
    description: 'Printer.',
  },
  {
    code: 4,
    key: 'scanner',
    name: 'Scanner',
    description: 'Document scanner.',
  },
  {
    code: 5,
    key: 'security_camera',
    name: 'Security camera',
    description: 'Security / surveillance camera.',
  },
  {
    code: 6,
    key: 'phone_fax',
    name: 'Phone / fax',
    description: 'Phone or fax machine.',
  },
  {
    code: 7,
    key: 'check_scanner',
    name: 'Check scanner',
    description: 'Check / deposit scanner.',
  },
  {
    code: 8,
    key: 'webcam',
    name: 'Webcam',
    description: 'Webcam.',
  },
  {
    code: 9,
    key: 'ipad',
    name: 'iPad',
    description: 'Tablet (iPad or similar).',
  },
  {
    code: 10,
    key: 'mobile_phone',
    name: 'Mobile phone',
    description: 'Mobile phone.',
  },
  {
    code: 11,
    key: 'card_terminal',
    name: 'Card terminal',
    description: 'Payment / card terminal.',
  },
  {
    code: 12,
    key: 'other',
    name: 'Other',
    description: 'Other business equipment.',
  },
] as const

export type BusinessEquipmentTypeKey = (typeof BUSINESS_EQUIPMENT_TYPES)[number]['key']

export const BUSINESS_EQUIPMENT_TYPE_BY_CODE: ReadonlyMap<number, BusinessEquipmentTypeDefinition> =
  new Map(BUSINESS_EQUIPMENT_TYPES.map((t) => [t.code, t]))

export const BUSINESS_EQUIPMENT_TYPE_BY_KEY: ReadonlyMap<string, BusinessEquipmentTypeDefinition> =
  new Map(BUSINESS_EQUIPMENT_TYPES.map((t) => [t.key, t]))

export function isBusinessEquipmentTypeKey(value: string): value is BusinessEquipmentTypeKey {
  return BUSINESS_EQUIPMENT_TYPE_BY_KEY.has(value)
}
