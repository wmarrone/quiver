const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

interface IsoDate {
  year: number
  month: number
  day: number
}

function parseIsoDate(value: string): IsoDate {
  const match = ISO_DATE.exec(value)
  if (!match) throw new Error('DOB must be YYYY-MM-DD')
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, month - 1, day))
  const real =
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  if (!real) throw new Error('DOB is not a calendar date')
  return { year, month, day }
}

/** Completed years of `dob` on `asOf`. Both are UTC calendar dates. */
export function completedYears(dob: string, asOf: string): number {
  const birth = parseIsoDate(dob)
  const on = parseIsoDate(asOf)
  let age = on.year - birth.year
  const beforeBirthday = on.month < birth.month || (on.month === birth.month && on.day < birth.day)
  if (beforeBirthday) age -= 1
  return age
}

function firstOfMonth(value: string): string {
  const date = parseIsoDate(value.trim())
  const month = String(date.month).padStart(2, '0')
  return `${String(date.year).padStart(4, '0')}-${month}-01`
}

function capToAge90(asOf: string): string {
  const on = parseIsoDate(asOf)
  const year = String(on.year - 90).padStart(4, '0')
  return `${year}-01-01`
}

/** Shift the day to 01, then cap a completed age of 90 or more to 1 January of asOf.year - 90. */
export function generalizeDob(value: string | null, asOf: string): string | null {
  if (value == null) return null
  const shifted = firstOfMonth(value)
  if (completedYears(shifted, asOf) >= 90) return capToAge90(asOf)
  return shifted
}
