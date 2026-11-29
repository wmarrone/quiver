export interface InsuranceTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Insurance subtype vocabulary for `vendor_contract.insurance_type`
 * (meaningful only when contract_type = insurance).
 * DB stores `code`; API/UI use `key`.
 * Array order is the dropdown order. `code` is not the array index.
 */
export const INSURANCE_TYPES = [
  {
    code: 1,
    key: 'general_liability',
    name: 'General liability',
    description: 'General liability insurance.',
  },
  {
    code: 2,
    key: 'property',
    name: 'Property',
    description: 'Property insurance.',
  },
  {
    code: 3,
    key: 'workers_comp',
    name: "Workers' compensation",
    description: "Workers' compensation insurance.",
  },
  {
    code: 4,
    key: 'professional_liability',
    name: 'Professional liability / malpractice',
    description: 'Professional / malpractice liability insurance.',
  },
  {
    code: 5,
    key: 'business_interruption',
    name: 'Business interruption',
    description: 'Business interruption insurance.',
  },
  {
    code: 6,
    key: 'cyber',
    name: 'Cyber',
    description: 'Cyber / data breach insurance.',
  },
  {
    code: 8,
    key: 'directors_officers',
    name: 'Directors & officers (D&O)',
    description: 'Directors and officers (D&O) liability insurance.',
  },
  {
    code: 7,
    key: 'other',
    name: 'Other',
    description: 'Other insurance type.',
  },
] as const satisfies readonly InsuranceTypeDefinition[]

export type InsuranceTypeKey = (typeof INSURANCE_TYPES)[number]['key']

export const INSURANCE_TYPE_BY_CODE: ReadonlyMap<number, (typeof INSURANCE_TYPES)[number]> =
  new Map(INSURANCE_TYPES.map((t) => [t.code, t]))

export const INSURANCE_TYPE_BY_KEY: ReadonlyMap<string, (typeof INSURANCE_TYPES)[number]> = new Map(
  INSURANCE_TYPES.map((t) => [t.key, t]),
)

export function isInsuranceTypeKey(value: string): value is InsuranceTypeKey {
  return INSURANCE_TYPE_BY_KEY.has(value)
}
