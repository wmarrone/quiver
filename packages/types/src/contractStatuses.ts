export interface ContractStatusDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Status vocabulary for `vendor_contract.status`.
 * DB stores `code`; API/UI use `key`.
 */
export const CONTRACT_STATUSES: readonly ContractStatusDefinition[] = [
  {
    code: 1,
    key: 'active',
    name: 'Active',
    description: 'Contract is currently in force.',
  },
  {
    code: 2,
    key: 'pending',
    name: 'Pending',
    description: 'Contract is pending activation or signature.',
  },
  {
    code: 3,
    key: 'expired',
    name: 'Expired',
    description: 'Contract has expired.',
  },
] as const

export type ContractStatusKey = (typeof CONTRACT_STATUSES)[number]['key']

export const CONTRACT_STATUS_BY_CODE: ReadonlyMap<number, ContractStatusDefinition> = new Map(
  CONTRACT_STATUSES.map((t) => [t.code, t]),
)

export const CONTRACT_STATUS_BY_KEY: ReadonlyMap<string, ContractStatusDefinition> = new Map(
  CONTRACT_STATUSES.map((t) => [t.key, t]),
)

export function isContractStatusKey(value: string): value is ContractStatusKey {
  return CONTRACT_STATUS_BY_KEY.has(value)
}
