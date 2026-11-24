export interface LicenseTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Business/facility license type vocabulary for `ops_license.license_type`.
 * DB stores `code`; API/UI use `key`.
 * (Distinct from per-person clinical credentials.)
 * Array order is the dropdown order. `code` is not the array index.
 */
export const LICENSE_TYPES = [
  {
    code: 1,
    key: 'business_operating',
    name: 'Business operating',
    description: 'Business operating license or permit.',
  },
  {
    code: 2,
    key: 'sales_tax',
    name: 'Sales tax',
    description: 'Sales tax permit or registration.',
  },
  {
    code: 3,
    key: 'facility',
    name: 'Facility',
    description: 'Facility license or healthcare facility permit.',
  },
  {
    code: 4,
    key: 'dispensing_business',
    name: 'Dispensing business',
    description: 'Hearing-aid / dispensing business license.',
  },
  {
    code: 5,
    key: 'dba',
    name: 'DBA',
    description: 'Doing-business-as / assumed name registration.',
  },
  {
    code: 6,
    key: 'state_entity',
    name: 'State entity',
    description: 'State entity / business entity registration.',
  },
  {
    code: 7,
    key: 'foreign_entity',
    name: 'Foreign entity',
    description: 'Foreign entity registration in another state.',
  },
  {
    code: 8,
    key: 'occupancy',
    name: 'Occupancy',
    description: 'Certificate of occupancy or occupancy permit.',
  },
  {
    code: 9,
    key: 'sign_permit',
    name: 'Sign permit',
    description: 'Signage permit.',
  },
  {
    code: 11,
    key: 'consumer_credit',
    name: 'Consumer credit',
    description: 'Consumer credit license.',
  },
  {
    code: 12,
    key: 'alarm_permit',
    name: 'Alarm permit',
    description: 'Alarm permit.',
  },
  {
    code: 10,
    key: 'other',
    name: 'Other',
    description: 'Other business/facility license type.',
  },
] as const satisfies readonly LicenseTypeDefinition[]

export type LicenseTypeKey = (typeof LICENSE_TYPES)[number]['key']

export const LICENSE_TYPE_BY_CODE: ReadonlyMap<number, (typeof LICENSE_TYPES)[number]> = new Map(
  LICENSE_TYPES.map((t) => [t.code, t]),
)

export const LICENSE_TYPE_BY_KEY: ReadonlyMap<string, (typeof LICENSE_TYPES)[number]> = new Map(
  LICENSE_TYPES.map((t) => [t.key, t]),
)

export function isLicenseTypeKey(value: string): value is LicenseTypeKey {
  return LICENSE_TYPE_BY_KEY.has(value)
}
