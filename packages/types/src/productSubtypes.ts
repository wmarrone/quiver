export interface ProductSubtypeDefinition {
  /** Four-character code stored in `subtype_code` columns. */
  readonly code: string
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized Suno product subtype vocabulary for `cdr_patient_device.subtype_code`
 * and `cdr_line_item.subtype_code`.
 */
export const PRODUCT_SUBTYPES: readonly ProductSubtypeDefinition[] = [
  {
    code: 'RCVR',
    key: 'receiver',
    name: 'Receiver',
    description: 'Hearing aid receiver.',
  },
  {
    code: 'ERMD',
    key: 'earmold',
    name: 'Earmold',
    description: 'Custom or stock earmold.',
  },
  {
    code: 'TUBE',
    key: 'tube',
    name: 'Tube',
    description: 'Tubing for BTE or similar devices.',
  },
  {
    code: 'DOME',
    key: 'dome',
    name: 'Dome',
    description: 'Dome or tip for receiver or tubing.',
  },
  {
    code: 'BATT',
    key: 'battery',
    name: 'Battery',
    description: 'Hearing aid battery.',
  },
  {
    code: 'CHRG',
    key: 'charger',
    name: 'Charger',
    description: 'Rechargeable device charger.',
  },
  {
    code: 'WARR',
    key: 'warranty',
    name: 'Warranty',
    description: 'Warranty product or extension.',
  },
  {
    code: 'REPR',
    key: 'repair',
    name: 'Repair',
    description: 'Repair service or part.',
  },
  {
    code: 'RMT',
    key: 'remote',
    name: 'Remote',
    description: 'Remote control or accessory.',
  },
  {
    code: 'SHIP',
    key: 'shipping_handling',
    name: 'Shipping & Handling',
    description: 'Shipping and handling charge.',
  },
  {
    code: 'EXAM',
    key: 'exam',
    name: 'Exam',
    description: 'Clinical exam product or service.',
  },
  {
    code: 'REST',
    key: 'restocking',
    name: 'Restocking',
    description: 'Restocking fee or product.',
  },
  {
    code: 'PLAN',
    key: 'service_plan',
    name: 'Service Plan',
    description: 'Service plan product.',
  },
  {
    code: 'OTHR',
    key: 'other',
    name: 'Other',
    description: 'Other or uncategorized subtype.',
  },
] as const

export type ProductSubtypeKey = (typeof PRODUCT_SUBTYPES)[number]['key']

export const PRODUCT_SUBTYPE_BY_CODE: ReadonlyMap<string, ProductSubtypeDefinition> = new Map(
  PRODUCT_SUBTYPES.map((s) => [s.code, s]),
)

export const PRODUCT_SUBTYPE_BY_KEY: ReadonlyMap<string, ProductSubtypeDefinition> = new Map(
  PRODUCT_SUBTYPES.map((s) => [s.key, s]),
)

export function isProductSubtypeKey(value: string): value is ProductSubtypeKey {
  return PRODUCT_SUBTYPE_BY_KEY.has(value)
}

export function isProductSubtypeCode(value: string): boolean {
  return PRODUCT_SUBTYPE_BY_CODE.has(value)
}
