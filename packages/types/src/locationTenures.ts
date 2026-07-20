export interface LocationTenureDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Tenure vocabulary for `location.tenure` (leased / owned).
 * Mortgage details live on `has_mortgage` + vendor contracts — not a third tenure key.
 * DB stores `code`; API/UI use `key`.
 */
export const LOCATION_TENURES: readonly LocationTenureDefinition[] = [
  {
    code: 1,
    key: 'leased',
    name: 'Leased',
    description: 'Location premises are leased.',
  },
  {
    code: 2,
    key: 'owned',
    name: 'Owned',
    description: 'Location premises are owned (see has_mortgage for financing).',
  },
] as const

export type LocationTenureKey = (typeof LOCATION_TENURES)[number]['key']

export const LOCATION_TENURE_BY_CODE: ReadonlyMap<number, LocationTenureDefinition> = new Map(
  LOCATION_TENURES.map((t) => [t.code, t]),
)

export const LOCATION_TENURE_BY_KEY: ReadonlyMap<string, LocationTenureDefinition> = new Map(
  LOCATION_TENURES.map((t) => [t.key, t]),
)

export function isLocationTenureKey(value: string): value is LocationTenureKey {
  return LOCATION_TENURE_BY_KEY.has(value)
}
