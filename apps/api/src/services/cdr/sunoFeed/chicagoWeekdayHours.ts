/** Monday–Friday 08:00–18:00 America/Chicago (inclusive start, exclusive end). */

const CHICAGO = 'America/Chicago'
const WEEKDAY_OPEN_HOUR = 8
const WEEKDAY_CLOSE_HOUR = 18

export type ChicagoWall = {
  weekday: string
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

export function chicagoWallParts(now: Date): ChicagoWall {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: CHICAGO,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return {
    weekday: parts.weekday ?? '',
    year: Number.parseInt(parts.year ?? '0', 10),
    month: Number.parseInt(parts.month ?? '0', 10),
    day: Number.parseInt(parts.day ?? '0', 10),
    hour: Number.parseInt(parts.hour ?? '0', 10),
    minute: Number.parseInt(parts.minute ?? '0', 10),
    second: Number.parseInt(parts.second ?? '0', 10),
  }
}

export function isChicagoWeekday(weekday: string): boolean {
  return weekday !== 'Sat' && weekday !== 'Sun'
}

/** Inclusive 08:00, exclusive 18:00, Monday–Friday America/Chicago. */
export function isChicagoWeekdayBusinessHours(now: Date): boolean {
  const wall = chicagoWallParts(now)
  if (!isChicagoWeekday(wall.weekday)) return false
  return wall.hour >= WEEKDAY_OPEN_HOUR && wall.hour < WEEKDAY_CLOSE_HOUR
}

export function chicagoWallToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0)
  for (let i = 0; i < 4; i++) {
    const seen = chicagoWallParts(new Date(utc))
    const seenAsUtc = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, 0)
    const target = Date.UTC(year, month - 1, day, hour, minute, 0)
    const delta = target - seenAsUtc
    utc += delta
    if (delta === 0) break
  }
  return new Date(utc)
}

function addChicagoCalendarDays(wall: ChicagoWall, days: number): ChicagoWall {
  const noonUtc = chicagoWallToUtc(wall.year, wall.month, wall.day, 12, 0)
  const shifted = new Date(noonUtc.getTime() + days * 24 * 60 * 60 * 1000)
  const next = chicagoWallParts(shifted)
  return {
    ...next,
    hour: wall.hour,
    minute: wall.minute,
    second: 0,
  }
}

/** Next Chicago `:00` / `:30` strictly after `now`. */
export function nextChicagoHalfHourAfter(now: Date): Date {
  const wall = chicagoWallParts(now)
  let hour = wall.hour
  let minute: number
  let dayOffset = 0
  if (wall.minute < 30) {
    minute = 30
  } else {
    minute = 0
    hour += 1
    if (hour >= 24) {
      hour = 0
      dayOffset = 1
    }
  }
  const day = dayOffset === 0 ? wall : addChicagoCalendarDays(wall, dayOffset)
  return chicagoWallToUtc(day.year, day.month, day.day, hour, minute)
}

/** Next Monday–Friday 08:00 America/Chicago strictly after `now` (includes today). */
export function nextChicagoWeekdayOpen(now: Date): Date {
  const wall = chicagoWallParts(now)
  if (isChicagoWeekday(wall.weekday)) {
    const todayOpen = chicagoWallToUtc(wall.year, wall.month, wall.day, WEEKDAY_OPEN_HOUR, 0)
    if (todayOpen.getTime() > now.getTime()) return todayOpen
  }
  for (let i = 1; i <= 8; i++) {
    const noon = addChicagoCalendarDays(wall, i)
    if (!isChicagoWeekday(noon.weekday)) continue
    const open = chicagoWallToUtc(noon.year, noon.month, noon.day, WEEKDAY_OPEN_HOUR, 0)
    if (open.getTime() > now.getTime()) return open
  }
  throw new Error('nextChicagoWeekdayOpen: no weekday 08:00 within 8 days')
}
