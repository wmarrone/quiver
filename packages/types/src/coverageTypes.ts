export interface CoverageTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized network/coverage-type vocabulary for
 * `cdr_patient_policy.coverage_type`. DB stores `code`; API/UI use `key`.
 *
 * Vendor-specific codes (e.g. Suno's `coverage_type` on insurance policies) are
 * mapped to these keys in the EHR adapter — see
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. Codes are Quiver-owned and
 * deliberately do **not** mirror any vendor's numbering.
 *
 * TODO(suno-codes): confirm full Suno `coverage_type` mapping. Today only Suno
 * `99 → other` is observed in production captures; remaining slots are placeholder
 * payer-network categories common in audiology benefits checks. See
 * `.cursor/plans/clinical_cdr_foundation_bb04e58c.plan.md` — "Weak Suno code-set
 * mappings" for review status.
 */
export const COVERAGE_TYPES: readonly CoverageTypeDefinition[] = [
  {
    code: 1,
    key: 'in_network',
    name: 'In Network',
    description: 'Coverage applies in-network only.',
  },
  {
    code: 2,
    key: 'out_of_network',
    name: 'Out of Network',
    description: 'Coverage applies out-of-network.',
  },
  {
    code: 3,
    key: 'hmo',
    name: 'HMO',
    description: 'HMO-style coverage network.',
  },
  {
    code: 4,
    key: 'ppo',
    name: 'PPO',
    description: 'PPO-style coverage network.',
  },
  {
    code: 5,
    key: 'epo',
    name: 'EPO',
    description: 'EPO-style coverage network.',
  },
  {
    code: 6,
    key: 'pos',
    name: 'POS',
    description: 'POS-style coverage network.',
  },
  {
    code: 7,
    key: 'hsa',
    name: 'HSA',
    description: 'Health savings account-eligible coverage.',
  },
  {
    code: 8,
    key: 'medicare_advantage',
    name: 'Medicare Advantage',
    description: 'Medicare Advantage plan coverage.',
  },
  {
    code: 9,
    key: 'medicaid',
    name: 'Medicaid',
    description: 'Medicaid coverage.',
  },
  {
    code: 10,
    key: 'other',
    name: 'Other',
    description: 'Other / unspecified coverage type (vendor "other" buckets land here).',
  },
] as const

export type CoverageTypeKey = (typeof COVERAGE_TYPES)[number]['key']

export const COVERAGE_TYPE_BY_CODE: ReadonlyMap<number, CoverageTypeDefinition> = new Map(
  COVERAGE_TYPES.map((t) => [t.code, t]),
)

export const COVERAGE_TYPE_BY_KEY: ReadonlyMap<string, CoverageTypeDefinition> = new Map(
  COVERAGE_TYPES.map((t) => [t.key, t]),
)

export function isCoverageTypeKey(value: string): value is CoverageTypeKey {
  return COVERAGE_TYPE_BY_KEY.has(value)
}
