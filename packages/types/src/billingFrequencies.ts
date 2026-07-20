export interface BillingFrequencyDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Billing frequency vocabulary for `vendor_contract.billing_frequency`.
 * DB stores `code`; API/UI use `key`.
 */
export const BILLING_FREQUENCIES: readonly BillingFrequencyDefinition[] = [
  {
    code: 1,
    key: 'monthly',
    name: 'Monthly',
    description: 'Billed monthly.',
  },
  {
    code: 2,
    key: 'quarterly',
    name: 'Quarterly',
    description: 'Billed quarterly.',
  },
  {
    code: 3,
    key: 'annual',
    name: 'Annual',
    description: 'Billed annually.',
  },
  {
    code: 4,
    key: 'one_time',
    name: 'One-time',
    description: 'One-time payment.',
  },
] as const

export type BillingFrequencyKey = (typeof BILLING_FREQUENCIES)[number]['key']

export const BILLING_FREQUENCY_BY_CODE: ReadonlyMap<number, BillingFrequencyDefinition> = new Map(
  BILLING_FREQUENCIES.map((t) => [t.code, t]),
)

export const BILLING_FREQUENCY_BY_KEY: ReadonlyMap<string, BillingFrequencyDefinition> = new Map(
  BILLING_FREQUENCIES.map((t) => [t.key, t]),
)

export function isBillingFrequencyKey(value: string): value is BillingFrequencyKey {
  return BILLING_FREQUENCY_BY_KEY.has(value)
}
