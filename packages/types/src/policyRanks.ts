export interface PolicyRankDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized coverage-rank vocabulary for `cdr_patient_policy.policy_rank`
 * (primary / secondary / tertiary). DB stores `code`; API/UI use `key`.
 *
 * Vendor-specific codes (e.g. Suno's `type` on `/v1/insurance-policies/`) are
 * mapped to these keys in the EHR adapter — see
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. Codes are Quiver-owned and
 * deliberately do **not** mirror any vendor's numbering.
 */
export const POLICY_RANKS: readonly PolicyRankDefinition[] = [
  {
    code: 1,
    key: 'primary',
    name: 'Primary',
    description: 'Primary insurance coverage.',
  },
  {
    code: 2,
    key: 'secondary',
    name: 'Secondary',
    description: 'Secondary insurance coverage.',
  },
  {
    code: 3,
    key: 'tertiary',
    name: 'Tertiary',
    description: 'Tertiary insurance coverage.',
  },
  {
    code: 4,
    key: 'other',
    name: 'Other',
    description: 'Other / unspecified coverage rank (vendor "other" buckets land here).',
  },
] as const

export type PolicyRankKey = (typeof POLICY_RANKS)[number]['key']

export const POLICY_RANK_BY_CODE: ReadonlyMap<number, PolicyRankDefinition> = new Map(
  POLICY_RANKS.map((t) => [t.code, t]),
)

export const POLICY_RANK_BY_KEY: ReadonlyMap<string, PolicyRankDefinition> = new Map(
  POLICY_RANKS.map((t) => [t.key, t]),
)

export function isPolicyRankKey(value: string): value is PolicyRankKey {
  return POLICY_RANK_BY_KEY.has(value)
}
