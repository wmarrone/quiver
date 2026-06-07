import type { AppointmentsHarvestState } from '@quiver/types'

export const APPOINTMENT_WINDOW_MAX_DAYS = 180
export const SALE_ITEM_WINDOW_MAX_DAYS = 365
export const MAX_APPOINTMENT_RANGE_YEARS = 10

const MS_PER_DAY = 24 * 60 * 60 * 1000

export type AppointmentWindow = {
  fromMoment: Date
  toMoment: Date
  phase: 'forward' | 'backward' | 'range'
}

export type AppointmentHarvestPlan = {
  windows: AppointmentWindow[]
  nextStateAfterAllSuccess: AppointmentsHarvestState
}

function subtractDays(date: Date, days: number): Date {
  return new Date(date.getTime() - days * MS_PER_DAY)
}

function maxDate(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b
}

function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b
}

export function computeAppointmentHarvestWindows(params: {
  current: AppointmentsHarvestState | undefined
  now: Date
  maxWindowDays?: number
  forwardOverlapDays?: number
  earliestBackfillEpoch: Date
}): AppointmentHarvestPlan {
  const maxWindowDays = params.maxWindowDays ?? 180
  const forwardOverlapDays = params.forwardOverlapDays ?? 14
  const { now, earliestBackfillEpoch } = params
  const current = params.current

  if (current?.forwardThroughMoment == null) {
    const fromMoment = subtractDays(now, maxWindowDays)
    return {
      windows: [{ fromMoment, toMoment: now, phase: 'forward' }],
      nextStateAfterAllSuccess: {
        forwardThroughMoment: now.toISOString(),
        backfillFromMoment: fromMoment.toISOString(),
        backfillCompletedAt: null,
      },
    }
  }

  const forwardThrough = new Date(current.forwardThroughMoment)
  const forwardFrom = maxDate(
    subtractDays(forwardThrough, forwardOverlapDays),
    subtractDays(now, maxWindowDays),
  )
  const windows: AppointmentWindow[] = [
    { fromMoment: forwardFrom, toMoment: now, phase: 'forward' },
  ]

  let backfillCompletedAt = current.backfillCompletedAt ?? null

  if (backfillCompletedAt == null && current.backfillFromMoment != null) {
    const backfillFrom = new Date(current.backfillFromMoment)
    if (backfillFrom.getTime() > earliestBackfillEpoch.getTime()) {
      const backwardFrom = maxDate(subtractDays(backfillFrom, maxWindowDays), earliestBackfillEpoch)
      windows.push({
        fromMoment: backwardFrom,
        toMoment: backfillFrom,
        phase: 'backward',
      })
      if (backwardFrom.getTime() <= earliestBackfillEpoch.getTime()) {
        backfillCompletedAt = now.toISOString()
      }
    } else {
      backfillCompletedAt = now.toISOString()
    }
  }

  const earliestTouched = windows.reduce(
    (earliest, w) => minDate(earliest, w.fromMoment),
    windows[0]!.fromMoment,
  )

  return {
    windows,
    nextStateAfterAllSuccess: {
      forwardThroughMoment: now.toISOString(),
      backfillFromMoment: earliestTouched.toISOString(),
      backfillCompletedAt,
    },
  }
}

export function parseAppointmentRangeFromMoment(raw: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T00:00:00.000Z`)
  }
  return new Date(raw)
}

export function validateAppointmentRangeFromMoment(fromMoment: Date, now: Date): string | null {
  if (Number.isNaN(fromMoment.getTime())) {
    return 'fromMoment is not a valid date'
  }
  if (fromMoment.getTime() > now.getTime()) {
    return 'fromMoment must not be in the future'
  }
  const earliestAllowed = new Date(
    now.getTime() - MAX_APPOINTMENT_RANGE_YEARS * 365.25 * MS_PER_DAY,
  )
  if (fromMoment.getTime() < earliestAllowed.getTime()) {
    return `fromMoment must be within the last ${MAX_APPOINTMENT_RANGE_YEARS} years`
  }
  return null
}

/** Splits [fromMoment, toMoment] into contiguous windows of at most maxWindowDays. */
export function computeAppointmentRangeWindows(params: {
  fromMoment: Date
  toMoment?: Date
  maxWindowDays?: number
}): AppointmentWindow[] {
  const toMoment = params.toMoment ?? new Date()
  const maxWindowDays = params.maxWindowDays ?? APPOINTMENT_WINDOW_MAX_DAYS
  const fromMoment = params.fromMoment

  if (fromMoment.getTime() >= toMoment.getTime()) {
    return []
  }

  const windows: AppointmentWindow[] = []
  let cursor = new Date(fromMoment)

  while (cursor.getTime() < toMoment.getTime()) {
    const windowEndMs = Math.min(cursor.getTime() + maxWindowDays * MS_PER_DAY, toMoment.getTime())
    const windowEnd = new Date(windowEndMs)
    windows.push({ fromMoment: new Date(cursor), toMoment: windowEnd, phase: 'range' })
    cursor = windowEnd
  }

  return windows
}
