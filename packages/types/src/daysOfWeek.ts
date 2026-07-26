export interface DayOfWeekDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly shortName: string
  readonly description: string
}

/**
 * Day-of-week vocabulary for `location_hours.day_of_week`.
 * Codes match JavaScript `Date#getDay` (0 = Sunday … 6 = Saturday).
 * DB stores `code`; API/UI use `key` or the numeric code interchangeably for hours rows.
 */
export const DAYS_OF_WEEK: readonly DayOfWeekDefinition[] = [
  {
    code: 0,
    key: 'sunday',
    name: 'Sunday',
    shortName: 'Sun',
    description: 'Sunday (JS getDay 0).',
  },
  {
    code: 1,
    key: 'monday',
    name: 'Monday',
    shortName: 'Mon',
    description: 'Monday (JS getDay 1).',
  },
  {
    code: 2,
    key: 'tuesday',
    name: 'Tuesday',
    shortName: 'Tue',
    description: 'Tuesday (JS getDay 2).',
  },
  {
    code: 3,
    key: 'wednesday',
    name: 'Wednesday',
    shortName: 'Wed',
    description: 'Wednesday (JS getDay 3).',
  },
  {
    code: 4,
    key: 'thursday',
    name: 'Thursday',
    shortName: 'Thu',
    description: 'Thursday (JS getDay 4).',
  },
  {
    code: 5,
    key: 'friday',
    name: 'Friday',
    shortName: 'Fri',
    description: 'Friday (JS getDay 5).',
  },
  {
    code: 6,
    key: 'saturday',
    name: 'Saturday',
    shortName: 'Sat',
    description: 'Saturday (JS getDay 6).',
  },
] as const

export type DayOfWeekKey = (typeof DAYS_OF_WEEK)[number]['key']

export const DAY_OF_WEEK_BY_CODE: ReadonlyMap<number, DayOfWeekDefinition> = new Map(
  DAYS_OF_WEEK.map((t) => [t.code, t]),
)

export const DAY_OF_WEEK_BY_KEY: ReadonlyMap<string, DayOfWeekDefinition> = new Map(
  DAYS_OF_WEEK.map((t) => [t.key, t]),
)

export function isDayOfWeekKey(value: string): value is DayOfWeekKey {
  return DAY_OF_WEEK_BY_KEY.has(value)
}

export function isDayOfWeekCode(value: number): boolean {
  return DAY_OF_WEEK_BY_CODE.has(value)
}
