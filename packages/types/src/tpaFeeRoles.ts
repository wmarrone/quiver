export interface TpaFeeRoleDefinition {
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Org-mapped role for FEE line-item descriptions used by VCP TPA economics.
 * Distinct from PRODUCT_TYPES (broad type_code) — this is a clinic-specific
 * classification of fee products (fitting vs testing vs add-on).
 */
export const TPA_FEE_ROLES: readonly TpaFeeRoleDefinition[] = [
  {
    key: 'tpa_fitting_fee',
    name: 'TPA fitting fee',
    description: 'Provider fitting / dispensing fee collected on a TPA sale.',
  },
  {
    key: 'tpa_testing_fee',
    name: 'TPA testing fee',
    description: 'Diagnostic / hearing-exam fee billed under a TPA arrangement.',
  },
  {
    key: 'tpa_addl',
    name: 'TPA add-on',
    description: 'Additional billable TPA revenue beyond the fitting fee.',
  },
  {
    key: 'ignore',
    name: 'Ignore',
    description: 'Exclude from TPA economics (shipping, returns, L&D, etc.).',
  },
] as const

export type TpaFeeRoleKey = (typeof TPA_FEE_ROLES)[number]['key']

export const TPA_FEE_ROLE_BY_KEY: ReadonlyMap<string, TpaFeeRoleDefinition> = new Map(
  TPA_FEE_ROLES.map((r) => [r.key, r]),
)

export function isTpaFeeRoleKey(value: string): value is TpaFeeRoleKey {
  return TPA_FEE_ROLE_BY_KEY.has(value)
}
