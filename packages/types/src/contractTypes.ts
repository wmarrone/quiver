export interface ContractTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Contract type vocabulary for `vendor_contract.contract_type`.
 * DB stores `code`; API/UI use `key`.
 */
export const CONTRACT_TYPES: readonly ContractTypeDefinition[] = [
  {
    code: 1,
    key: 'rent',
    name: 'Rent / Lease',
    description: 'Commercial rent or lease agreement.',
  },
  {
    code: 2,
    key: 'mortgage',
    name: 'Mortgage',
    description: 'Mortgage or property financing agreement.',
  },
  {
    code: 3,
    key: 'insurance',
    name: 'Insurance',
    description: 'Insurance policy (see insurance_type for subtype).',
  },
  {
    code: 4,
    key: 'hvac',
    name: 'HVAC',
    description: 'Heating, ventilation, and air conditioning service contract.',
  },
  {
    code: 5,
    key: 'security',
    name: 'Security',
    description: 'Security system or monitoring contract.',
  },
  {
    code: 6,
    key: 'utilities',
    name: 'Utilities',
    description: 'Utility service agreement (electric, gas, water, etc.).',
  },
  {
    code: 7,
    key: 'telecom',
    name: 'Telecom',
    description: 'Phone, internet, or telecom service contract.',
  },
  {
    code: 8,
    key: 'cleaning',
    name: 'Cleaning',
    description: 'Janitorial or cleaning service contract.',
  },
  {
    code: 9,
    key: 'waste',
    name: 'Waste',
    description: 'Waste removal or recycling service contract.',
  },
  {
    code: 10,
    key: 'equipment_maintenance',
    name: 'Equipment maintenance',
    description: 'Equipment maintenance or service contract.',
  },
  {
    code: 11,
    key: 'other',
    name: 'Other',
    description: 'Other vendor contract type.',
  },
] as const

export type ContractTypeKey = (typeof CONTRACT_TYPES)[number]['key']

export const CONTRACT_TYPE_BY_CODE: ReadonlyMap<number, ContractTypeDefinition> = new Map(
  CONTRACT_TYPES.map((t) => [t.code, t]),
)

export const CONTRACT_TYPE_BY_KEY: ReadonlyMap<string, ContractTypeDefinition> = new Map(
  CONTRACT_TYPES.map((t) => [t.key, t]),
)

export function isContractTypeKey(value: string): value is ContractTypeKey {
  return CONTRACT_TYPE_BY_KEY.has(value)
}
