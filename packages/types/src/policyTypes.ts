export interface PolicyTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized insurance plan/product type vocabulary for
 * `cdr_patient_policy.policy_type`. DB stores `code`; API/UI use `key`.
 *
 * Vendor-specific codes (e.g. Suno's `policy_type` on `/v1/insurance-policies/`)
 * are mapped to these keys in the EHR adapter — see
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. Codes are Quiver-owned and
 * deliberately do **not** mirror any vendor's numbering.
 */
export const POLICY_TYPES: readonly PolicyTypeDefinition[] = [
  {
    code: 1,
    key: 'commercial',
    name: 'Commercial',
    description: 'Commercial health plan.',
  },
  {
    code: 2,
    key: 'ppo',
    name: 'PPO',
    description: 'Preferred provider organization plan.',
  },
  {
    code: 3,
    key: 'hmo',
    name: 'HMO',
    description: 'Health maintenance organization plan.',
  },
  {
    code: 4,
    key: 'epo',
    name: 'EPO',
    description: 'Exclusive provider organization plan.',
  },
  {
    code: 5,
    key: 'pos',
    name: 'POS',
    description: 'Point of service plan.',
  },
  {
    code: 6,
    key: 'snp',
    name: 'SNP',
    description: 'Special needs plan.',
  },
  {
    code: 7,
    key: 'medicaid',
    name: 'Medicaid',
    description: 'Medicaid plan.',
  },
  {
    code: 8,
    key: 'workers_compensation',
    name: 'Workers Compensation',
    description: 'Workers compensation coverage.',
  },
  {
    code: 9,
    key: 'third_party',
    name: 'Third Party',
    description: 'Third-party payer plan.',
  },
  {
    code: 10,
    key: 'medicare',
    name: 'Medicare',
    description: 'Medicare plan.',
  },
  {
    code: 11,
    key: 'supplement',
    name: 'Supplement',
    description: 'Medicare supplement or similar supplemental plan.',
  },
  {
    code: 12,
    key: 'hdhp',
    name: 'HDHP',
    description: 'High-deductible health plan.',
  },
] as const

export type PolicyTypeKey = (typeof POLICY_TYPES)[number]['key']

export const POLICY_TYPE_BY_CODE: ReadonlyMap<number, PolicyTypeDefinition> = new Map(
  POLICY_TYPES.map((t) => [t.code, t]),
)

export const POLICY_TYPE_BY_KEY: ReadonlyMap<string, PolicyTypeDefinition> = new Map(
  POLICY_TYPES.map((t) => [t.key, t]),
)

export function isPolicyTypeKey(value: string): value is PolicyTypeKey {
  return POLICY_TYPE_BY_KEY.has(value)
}
