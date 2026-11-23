export interface ContractTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Contract type vocabulary for `vendor_contract.contract_type`.
 * DB stores `code`; API/UI use `key`.
 * Array order is the dropdown order. `code` is not the array index.
 */
export const CONTRACT_TYPES = [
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
    code: 12,
    key: 'payer_agreement',
    name: 'Payer agreement',
    description: 'Agreement with a payer, such as a health plan or third-party administrator.',
  },
  {
    code: 13,
    key: 'marketing',
    name: 'Marketing / advertising',
    description: 'Marketing or advertising agreement.',
  },
  {
    code: 14,
    key: 'practice_software',
    name: 'Practice software',
    description: 'EMR, practice-management, or other practice software agreement.',
  },
  {
    code: 15,
    key: 'it_services',
    name: 'IT services',
    description: 'IT or managed-services agreement.',
  },
  {
    code: 16,
    key: 'referral_partnership',
    name: 'Referral partnership',
    description: 'Referral partnership agreement.',
  },
  {
    code: 17,
    key: 'equipment_rental',
    name: 'Equipment rental',
    description: 'Equipment rental agreement, distinct from equipment maintenance.',
  },
  {
    code: 18,
    key: 'peo',
    name: 'PEO (professional employer organization)',
    description: 'Professional employer organization agreement.',
  },
  {
    code: 19,
    key: 'debt_financing',
    name: 'Debt / financing',
    description:
      'Non-mortgage debt, such as an equipment loan, line of credit, or acquisition note. Mortgages stay under Mortgage.',
  },
  {
    code: 20,
    key: 'oem_supply',
    name: 'OEM supply / purchase commitment',
    description: 'OEM supply agreement or purchase commitment.',
  },
  {
    code: 11,
    key: 'other',
    name: 'Other',
    description: 'Other vendor contract type.',
  },
] as const satisfies readonly ContractTypeDefinition[]

export type ContractTypeKey = (typeof CONTRACT_TYPES)[number]['key']

export const CONTRACT_TYPE_BY_CODE: ReadonlyMap<number, (typeof CONTRACT_TYPES)[number]> = new Map(
  CONTRACT_TYPES.map((t) => [t.code, t]),
)

export const CONTRACT_TYPE_BY_KEY: ReadonlyMap<string, (typeof CONTRACT_TYPES)[number]> = new Map(
  CONTRACT_TYPES.map((t) => [t.key, t]),
)

export function isContractTypeKey(value: string): value is ContractTypeKey {
  return CONTRACT_TYPE_BY_KEY.has(value)
}
