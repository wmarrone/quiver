export interface NonclinicalScopeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Stored on `user_org_membership.nonclinical_scope`.
 * DB stores `code`; API/UI use `key`.
 * Resolved request scope (`unrestricted` | `none` | `units`) is derived at runtime
 * and is not this vocabulary — `practice` membership maps to unrestricted.
 */
export const NONCLINICAL_SCOPES = [
  {
    code: 0,
    key: 'none' as const,
    name: 'None',
    description: 'No non-clinical (IWMS, user admin, planner actuals, financial) access.',
  },
  {
    code: 1,
    key: 'practice' as const,
    name: 'Entire practice',
    description:
      'Unrestricted within this practice, including current and future operating units and unassigned locations.',
  },
  {
    code: 2,
    key: 'units' as const,
    name: 'Selected operating units',
    description: 'Non-clinical access limited to the granted operating units’ locations.',
  },
] as const satisfies readonly NonclinicalScopeDefinition[]

export type NonclinicalScopeKey = (typeof NONCLINICAL_SCOPES)[number]['key']

/** Resolved per-request capability kind (not stored). */
export type NonclinicalScopeKind = 'unrestricted' | 'none' | 'units'

export const NONCLINICAL_SCOPE_BY_CODE: ReadonlyMap<number, NonclinicalScopeDefinition> = new Map(
  NONCLINICAL_SCOPES.map((t) => [t.code, t]),
)

export const NONCLINICAL_SCOPE_BY_KEY: ReadonlyMap<string, NonclinicalScopeDefinition> = new Map(
  NONCLINICAL_SCOPES.map((t) => [t.key, t]),
)

export function isNonclinicalScopeKey(value: string): value is NonclinicalScopeKey {
  return NONCLINICAL_SCOPE_BY_KEY.has(value)
}
