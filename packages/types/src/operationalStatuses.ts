export interface OperationalStatusDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Operational-status vocabulary for `location.operational_status`.
 * Distinct from soft-deactivation (`deactivated_at`). DB stores `code`; API/UI use `key`.
 */
export const OPERATIONAL_STATUSES: readonly OperationalStatusDefinition[] = [
  {
    code: 1,
    key: 'onboarding',
    name: 'Onboarding',
    description: 'Location is being onboarded / not yet fully operational.',
  },
  {
    code: 2,
    key: 'active',
    name: 'Active',
    description: 'Location is actively operating.',
  },
  {
    code: 3,
    key: 'closed',
    name: 'Closed',
    description: 'Location has permanently closed for patient care.',
  },
] as const

export type OperationalStatusKey = (typeof OPERATIONAL_STATUSES)[number]['key']

export const OPERATIONAL_STATUS_BY_CODE: ReadonlyMap<number, OperationalStatusDefinition> = new Map(
  OPERATIONAL_STATUSES.map((t) => [t.code, t]),
)

export const OPERATIONAL_STATUS_BY_KEY: ReadonlyMap<string, OperationalStatusDefinition> = new Map(
  OPERATIONAL_STATUSES.map((t) => [t.key, t]),
)

export function isOperationalStatusKey(value: string): value is OperationalStatusKey {
  return OPERATIONAL_STATUS_BY_KEY.has(value)
}
