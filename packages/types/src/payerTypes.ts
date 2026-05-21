export interface PayerTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized payer / insurance program category for
 * `cdr_patient_policy.payer_type` (CMS-1500 Box 1–style values: Medicare,
 * Medicaid, TRICARE, …). DB stores `code`; API/UI use `key`.
 *
 * Not plan product shape (`policy_type` = Commercial, PPO, HMO) and not
 * coordination rank (`policy_rank` = primary / secondary).
 *
 * Suno's insurance-policy field `coverage_type` is a misleading vendor name;
 * map it in the EHR adapter — see `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`.
 */
export const PAYER_TYPES: readonly PayerTypeDefinition[] = [
  {
    code: 1,
    key: 'medicare',
    name: 'Medicare',
    description: 'Medicare program coverage.',
  },
  {
    code: 2,
    key: 'medicaid',
    name: 'Medicaid',
    description: 'Medicaid program coverage.',
  },
  {
    code: 3,
    key: 'tricare',
    name: 'TRICARE',
    description: 'TRICARE program coverage.',
  },
  {
    code: 4,
    key: 'champva',
    name: 'CHAMPVA',
    description: 'CHAMPVA program coverage.',
  },
  {
    code: 5,
    key: 'group_health_plan',
    name: 'Group Health Plan',
    description: 'Group health plan program coverage.',
  },
  {
    code: 6,
    key: 'feca_black_lung',
    name: 'FECA Black Lung',
    description: 'FECA black lung program coverage.',
  },
  {
    code: 7,
    key: 'other',
    name: 'Other',
    description: 'Other / unspecified payer program category.',
  },
] as const

export type PayerTypeKey = (typeof PAYER_TYPES)[number]['key']

export const PAYER_TYPE_BY_CODE: ReadonlyMap<number, PayerTypeDefinition> = new Map(
  PAYER_TYPES.map((t) => [t.code, t]),
)

export const PAYER_TYPE_BY_KEY: ReadonlyMap<string, PayerTypeDefinition> = new Map(
  PAYER_TYPES.map((t) => [t.key, t]),
)

export function isPayerTypeKey(value: string): value is PayerTypeKey {
  return PAYER_TYPE_BY_KEY.has(value)
}
