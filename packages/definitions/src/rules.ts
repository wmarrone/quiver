import { PRODUCT_TYPE_BY_KEY, type ProductTypeKey } from '@quiver/types'

/** Days from a qualifying hearing test in which a hearing-aid sale counts as a close. */
export const NEW_PATIENT_WINDOW_DAYS = 90

/** Invoice statuses that are never a sale and never invoiced dollars. */
export const EXCLUDED_INVOICE_STATUSES = ['draft', 'canceled'] as const

export function productTypeCode(key: ProductTypeKey): string {
  const definition = PRODUCT_TYPE_BY_KEY.get(key)
  if (definition == null) throw new Error(`Unknown product type key: ${key}`)
  return definition.code
}

export const HEARING_AID_TYPE_CODE = productTypeCode('hearing_aid')

/** Physical goods whose lines are delivered (`delivered_at`). */
export const DEVICE_PRODUCT_TYPE_KEYS = [
  'hearing_aid',
  'accessory',
  'supply',
  'cochlear_implant',
] as const satisfies readonly ProductTypeKey[]

/** Devices whose lines should carry a serial number. */
export const SERIAL_PRODUCT_TYPE_KEYS = [
  'hearing_aid',
  'cochlear_implant',
] as const satisfies readonly ProductTypeKey[]

export const DEVICE_TYPE_CODES: readonly string[] = DEVICE_PRODUCT_TYPE_KEYS.map(productTypeCode)
export const SERIAL_TYPE_CODES: readonly string[] = SERIAL_PRODUCT_TYPE_KEYS.map(productTypeCode)
