import type { ReasonCode } from './reasons.js'

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export interface IsoParts {
  year: number
  month: number
  day: number
}

/** Calendar parts, or null when the text is not a real UTC date. Years 0000–0099 use setUTCFullYear. */
export function readIsoDate(value: string): IsoParts | null {
  const match = ISO_DATE.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, month - 1, day))
  utc.setUTCFullYear(year, month - 1, day)
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

/** A stored date of birth. Null means the value is already empty or readable. */
export function classifyDob(value: string | null): ReasonCode | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (!ISO_DATE.test(trimmed)) return 'dob_unreadable'
  const parts = readIsoDate(trimmed)
  if (!parts) return 'dob_unreadable'
  if (parts.year < 100) return 'dob_year_out_of_range'
  return null
}

/** DATETIME and TIMESTAMP values the map transforms. A valid Date or ISO text is readable. */
const DATETIME_TEXT = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?$/

export function classifyDatetime(value: unknown): ReasonCode | null {
  if (value == null) return null
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return 'datetime_unreadable'
    return null
  }
  if (typeof value !== 'string') return 'datetime_unreadable'
  const text = value.trim()
  if (text.length === 10 && readIsoDate(text) !== null) return null
  const match = DATETIME_TEXT.exec(text)
  if (!match || readIsoDate(match[1] ?? '') === null) return 'datetime_unreadable'
  const hour = Number(match[2])
  const minute = Number(match[3])
  const second = Number(match[4])
  if (hour > 23 || minute > 59 || second > 59) return 'datetime_unreadable'
  return null
}

/** ISO date text for a Date, or null when the Date cannot be read. */
export function dateText(value: Date): string | null {
  if (classifyDatetime(value) !== null) return null
  try {
    return value.toISOString().slice(0, 10)
  } catch {
    return null
  }
}

/** A scrub_fake leaf that is not text. Null and text are left to the scrub. */
export function classifyJsonLeaf(leaf: unknown): ReasonCode | null {
  if (leaf == null || typeof leaf === 'string') return null
  return 'json_value_unreadable'
}
