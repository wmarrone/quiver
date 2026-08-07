export interface PhoneTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized phone-type vocabulary for `cdr_patient.phone_type`,
 * `cdr_patient.secondary_phone_type`, and operational `location.phone_type`.
 * DB stores `code`; API/UI use `key`.
 *
 * Vendor-specific codes (e.g. Suno's `phone_type`) are mapped to these keys
 * inside the EHR adapter — never persisted directly. The Suno mapping lives in
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`.
 */
export const PHONE_TYPES: readonly PhoneTypeDefinition[] = [
  {
    code: 1,
    key: 'mobile',
    name: 'Mobile',
    description: 'Mobile / cellular phone.',
  },
  {
    code: 2,
    key: 'landline',
    name: 'Landline',
    description: 'Home or other landline.',
  },
  {
    code: 3,
    key: 'work',
    name: 'Work',
    description: 'Office or workplace phone.',
  },
] as const

export type PhoneTypeKey = (typeof PHONE_TYPES)[number]['key']

export const PHONE_TYPE_BY_CODE: ReadonlyMap<number, PhoneTypeDefinition> = new Map(
  PHONE_TYPES.map((t) => [t.code, t]),
)

export const PHONE_TYPE_BY_KEY: ReadonlyMap<string, PhoneTypeDefinition> = new Map(
  PHONE_TYPES.map((t) => [t.key, t]),
)

export function isPhoneTypeKey(value: string): value is PhoneTypeKey {
  return PHONE_TYPE_BY_KEY.has(value)
}
