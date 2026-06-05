export interface ProductTypeDefinition {
  /** Four-character code stored in `type_code` columns. */
  readonly code: string
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized Suno product type vocabulary for `cdr_patient_device.type_code`
 * and `cdr_line_item.type_code`. DB stores `code`; API/UI use `key` or `code`.
 *
 * Vendor-specific codes (Suno `type` on `/v1/devices/` or CSV `Type` labels) are
 * mapped in `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`.
 */
export const PRODUCT_TYPES: readonly ProductTypeDefinition[] = [
  {
    code: 'SVC',
    key: 'service',
    name: 'Service',
    description: 'Clinical or professional service.',
  },
  {
    code: 'HAID',
    key: 'hearing_aid',
    name: 'Hearing Aid',
    description: 'Hearing aid device.',
  },
  {
    code: 'ACC',
    key: 'accessory',
    name: 'Accessory',
    description: 'Hearing aid accessory or component.',
  },
  {
    code: 'FEE',
    key: 'fee',
    name: 'Fee',
    description: 'Fee or charge line.',
  },
  {
    code: 'SUP',
    key: 'supply',
    name: 'Supply',
    description: 'Clinical or office supply.',
  },
  {
    code: 'COIM',
    key: 'cochlear_implant',
    name: 'Cochlear Implant',
    description: 'Cochlear implant device or component.',
  },
] as const

export type ProductTypeKey = (typeof PRODUCT_TYPES)[number]['key']

export const PRODUCT_TYPE_BY_CODE: ReadonlyMap<string, ProductTypeDefinition> = new Map(
  PRODUCT_TYPES.map((t) => [t.code, t]),
)

export const PRODUCT_TYPE_BY_KEY: ReadonlyMap<string, ProductTypeDefinition> = new Map(
  PRODUCT_TYPES.map((t) => [t.key, t]),
)

export function isProductTypeKey(value: string): value is ProductTypeKey {
  return PRODUCT_TYPE_BY_KEY.has(value)
}

export function isProductTypeCode(value: string): boolean {
  return PRODUCT_TYPE_BY_CODE.has(value)
}
