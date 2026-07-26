export interface OpsScopeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Scope vocabulary shared by `vendor_contract.scope` and `ops_license.scope`.
 * DB stores `code`; API/UI use `key`.
 */
export const OPS_SCOPES: readonly OpsScopeDefinition[] = [
  {
    code: 1,
    key: 'location',
    name: 'Location',
    description: 'Applies to a single location.',
  },
  {
    code: 2,
    key: 'practice',
    name: 'Practice',
    description: 'Applies to the practice (optionally narrowed to specific locations).',
  },
  {
    code: 3,
    key: 'network',
    name: 'Network',
    description:
      'Applies across a network portfolio (optionally narrowed to specific member practices).',
  },
] as const

export type OpsScopeKey = (typeof OPS_SCOPES)[number]['key']

export const OPS_SCOPE_BY_CODE: ReadonlyMap<number, OpsScopeDefinition> = new Map(
  OPS_SCOPES.map((t) => [t.code, t]),
)

export const OPS_SCOPE_BY_KEY: ReadonlyMap<string, OpsScopeDefinition> = new Map(
  OPS_SCOPES.map((t) => [t.key, t]),
)

export function isOpsScopeKey(value: string): value is OpsScopeKey {
  return OPS_SCOPE_BY_KEY.has(value)
}
