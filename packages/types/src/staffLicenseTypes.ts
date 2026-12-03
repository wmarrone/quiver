export interface StaffLicenseTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * State professional licensure type vocabulary for `staff_license.license_type`.
 * DB stores `code`; API/UI use `key`.
 * Distinct from facility `LICENSE_TYPES` and future non-licensure `STAFF_CREDENTIALS`.
 */
export const STAFF_LICENSE_TYPES = [
  {
    code: 1,
    key: 'audiologist',
    name: 'Audiologist',
    description: 'State audiology license.',
  },
  {
    code: 2,
    key: 'hearing_aid_dispenser',
    name: 'Hearing aid dispenser',
    description: 'State hearing aid dispenser / specialist license.',
  },
  {
    code: 3,
    key: 'other',
    name: 'Other',
    description: 'Other state professional license.',
  },
] as const satisfies readonly StaffLicenseTypeDefinition[]

export type StaffLicenseTypeKey = (typeof STAFF_LICENSE_TYPES)[number]['key']

export const STAFF_LICENSE_TYPE_BY_CODE: ReadonlyMap<number, (typeof STAFF_LICENSE_TYPES)[number]> =
  new Map(STAFF_LICENSE_TYPES.map((t) => [t.code, t]))

export const STAFF_LICENSE_TYPE_BY_KEY: ReadonlyMap<string, (typeof STAFF_LICENSE_TYPES)[number]> =
  new Map(STAFF_LICENSE_TYPES.map((t) => [t.key, t]))

export function isStaffLicenseTypeKey(value: string): value is StaffLicenseTypeKey {
  return STAFF_LICENSE_TYPE_BY_KEY.has(value)
}
