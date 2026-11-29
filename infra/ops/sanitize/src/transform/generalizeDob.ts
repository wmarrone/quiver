import { classifyDob, readIsoDate, type IsoParts } from '../badValues/classify.js'

function parseIsoDate(value: string): IsoParts {
  const parsed = readIsoDate(value.trim())
  if (!parsed) throw new Error('DOB is not a calendar date')
  return parsed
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

export function capToAge90(asOf: string): string {
  const on = parseIsoDate(asOf)
  const year = String(on.year - 90).padStart(4, '0')
  return `${year}-01-01`
}

/** Shift the day to 01, then cap a completed age of 90 or more to 1 January of asOf.year - 90. A bad stored value becomes null. A bad as-of still throws. */
export function generalizeDob(value: string | null, asOf: string): string | null {
  if (value == null) return null
  if (classifyDob(value) !== null) return null
  const shifted = firstOfMonth(value)
  if (completedYears(shifted, asOf) >= 90) return capToAge90(asOf)
  return shifted
}
