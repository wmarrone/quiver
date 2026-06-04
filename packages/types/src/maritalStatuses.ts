export interface MaritalStatusDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized marital-status vocabulary for `cdr_patient.marital_status`.
 * DB stores `code`; API/UI use `key`.
 *
 * Vendor-specific codes (e.g. Suno's `marital_status` where `99=Other`) are
 * mapped to these keys in the EHR adapter — see
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. Codes are Quiver-owned and
 * deliberately do **not** mirror any vendor's numbering.
 */
export const MARITAL_STATUSES: readonly MaritalStatusDefinition[] = [
  {
    code: 1,
    key: 'single',
    name: 'Single',
    description: 'Single, never married.',
  },
  {
    code: 2,
    key: 'married',
    name: 'Married',
    description: 'Currently married.',
  },
  {
    code: 3,
    key: 'divorced',
    name: 'Divorced',
    description: 'Divorced.',
  },
  {
    code: 4,
    key: 'domestic_partner',
    name: 'Domestic Partner',
    description: 'In a registered or recognized domestic partnership.',
  },
  {
    code: 5,
    key: 'legally_separated',
    name: 'Legally Separated',
    description: 'Legally separated but not yet divorced.',
  },
  {
    code: 6,
    key: 'widowed',
    name: 'Widowed',
    description: 'Widowed.',
  },
  {
    code: 7,
    key: 'other',
    name: 'Other',
    description: 'Other / unspecified marital status (vendor "other" buckets land here).',
  },
] as const

export type MaritalStatusKey = (typeof MARITAL_STATUSES)[number]['key']

export const MARITAL_STATUS_BY_CODE: ReadonlyMap<number, MaritalStatusDefinition> = new Map(
  MARITAL_STATUSES.map((t) => [t.code, t]),
)

export const MARITAL_STATUS_BY_KEY: ReadonlyMap<string, MaritalStatusDefinition> = new Map(
  MARITAL_STATUSES.map((t) => [t.key, t]),
)

export function isMaritalStatusKey(value: string): value is MaritalStatusKey {
  return MARITAL_STATUS_BY_KEY.has(value)
}
