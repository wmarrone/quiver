export interface OperatingScheduleDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Operating-schedule vocabulary for `location.operating_schedule`.
 * DB stores `code`; API/UI use `key`.
 */
export const OPERATING_SCHEDULES: readonly OperatingScheduleDefinition[] = [
  {
    code: 1,
    key: 'full_time',
    name: 'Full-time',
    description: 'Location operates on a full-time schedule.',
  },
  {
    code: 2,
    key: 'part_time',
    name: 'Part-time',
    description: 'Location operates on a part-time schedule.',
  },
] as const

export type OperatingScheduleKey = (typeof OPERATING_SCHEDULES)[number]['key']

export const OPERATING_SCHEDULE_BY_CODE: ReadonlyMap<number, OperatingScheduleDefinition> = new Map(
  OPERATING_SCHEDULES.map((t) => [t.code, t]),
)

export const OPERATING_SCHEDULE_BY_KEY: ReadonlyMap<string, OperatingScheduleDefinition> = new Map(
  OPERATING_SCHEDULES.map((t) => [t.key, t]),
)

export function isOperatingScheduleKey(value: string): value is OperatingScheduleKey {
  return OPERATING_SCHEDULE_BY_KEY.has(value)
}
