/** CSV-owned unique columns on `cdr_patient_device`. API harvest must strip these. */
export const CDR_PATIENT_DEVICE_CSV_OWNED_KEYS = [
  'hasSale',
  'isInUse',
  'isActive',
  'discardedAt',
  'invoiceId',
  'lineItemId',
] as const

export type CdrPatientDeviceCsvOwnedKey = (typeof CDR_PATIENT_DEVICE_CSV_OWNED_KEYS)[number]

export function stripDeviceCsvOwnedKeys<T extends object>(partial: T): T {
  const out = { ...partial } as T & Record<string, unknown>
  for (const key of CDR_PATIENT_DEVICE_CSV_OWNED_KEYS) {
    delete out[key]
  }
  return out
}
