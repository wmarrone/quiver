export interface UsTimeZoneDefinition {
  readonly id: string
  readonly label: string
}

/**
 * US IANA time-zone ids used for `location.time_zone`.
 * Stored as the IANA string (not a tinyint code).
 */
export const US_TIME_ZONES: readonly UsTimeZoneDefinition[] = [
  { id: 'America/New_York', label: 'Eastern' },
  { id: 'America/Chicago', label: 'Central' },
  { id: 'America/Denver', label: 'Mountain' },
  { id: 'America/Phoenix', label: 'Mountain (no DST — AZ)' },
  { id: 'America/Los_Angeles', label: 'Pacific' },
  { id: 'America/Anchorage', label: 'Alaska' },
  { id: 'Pacific/Honolulu', label: 'Hawaii' },
] as const

export type UsTimeZoneId = (typeof US_TIME_ZONES)[number]['id']

export const US_TIME_ZONE_BY_ID: ReadonlyMap<string, UsTimeZoneDefinition> = new Map(
  US_TIME_ZONES.map((t) => [t.id, t]),
)

export function isUsTimeZoneId(value: string): value is UsTimeZoneId {
  return US_TIME_ZONE_BY_ID.has(value)
}

/**
 * Planner trailing windows and plan completed months share this zone.
 * Independent of a location's stored zone and of the null-location fallback,
 * so changing that fallback cannot move planner month keys.
 */
export const PLANNER_REFERENCE_TIME_ZONE: UsTimeZoneId = 'America/Chicago'
