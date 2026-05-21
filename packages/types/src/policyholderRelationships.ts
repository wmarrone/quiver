export interface PolicyholderRelationshipDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized vocabulary for the patient's relationship to the
 * policyholder on `cdr_patient_policy.policyholder_relationship`. DB stores
 * `code`; API/UI use `key`. This follows the X12/HCFA convention where the
 * relationship is described from the patient's perspective (i.e. `child`
 * means the patient is a child on the policyholder's plan).
 *
 * Vendor-specific codes (e.g. Suno's `policyholder_relationship`) are mapped to
 * these keys in the EHR adapter — see
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`. Codes are Quiver-owned and
 * deliberately do **not** mirror any vendor's numbering.
 *
 * TODO(suno-codes): extend entries when Suno policyholder_relationship code set
 * is confirmed (see "Weak Suno code-set mappings" in
 * `.cursor/plans/clinical_cdr_foundation_bb04e58c.plan.md`).
 */
export const POLICYHOLDER_RELATIONSHIPS: readonly PolicyholderRelationshipDefinition[] = [
  {
    code: 1,
    key: 'self',
    name: 'Self',
    description: 'Patient is the policyholder.',
  },
  {
    code: 2,
    key: 'spouse',
    name: 'Spouse',
    description: 'Patient is the spouse of the policyholder.',
  },
  {
    code: 3,
    key: 'child',
    name: 'Child',
    description: 'Patient is a child or dependent of the policyholder.',
  },
  {
    code: 4,
    key: 'other',
    name: 'Other',
    description: 'Other relationship between the patient and the policyholder.',
  },
] as const

export type PolicyholderRelationshipKey = (typeof POLICYHOLDER_RELATIONSHIPS)[number]['key']

export const POLICYHOLDER_RELATIONSHIP_BY_CODE: ReadonlyMap<
  number,
  PolicyholderRelationshipDefinition
> = new Map(POLICYHOLDER_RELATIONSHIPS.map((t) => [t.code, t]))

export const POLICYHOLDER_RELATIONSHIP_BY_KEY: ReadonlyMap<
  string,
  PolicyholderRelationshipDefinition
> = new Map(POLICYHOLDER_RELATIONSHIPS.map((t) => [t.key, t]))

export function isPolicyholderRelationshipKey(value: string): value is PolicyholderRelationshipKey {
  return POLICYHOLDER_RELATIONSHIP_BY_KEY.has(value)
}
