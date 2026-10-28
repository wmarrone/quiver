function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/
const US_DATE_24H = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/
const CLOCK_12H = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i

function utcFromParts(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null
  }
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

/** 12:xx AM → hour 0; 12:xx PM → hour 12. Naive `hour + (PM ? 12 : 0)` is wrong. */
export function parseTwelveHourClockToUtcParts(raw: string): {
  hour: number
  minute: number
  second: number
} | null {
  const match = CLOCK_12H.exec(raw.trim())
  if (match == null) return null
  const hour12 = Number.parseInt(match[1]!, 10)
  const minute = Number.parseInt(match[2]!, 10)
  const second = match[3] != null ? Number.parseInt(match[3]!, 10) : 0
  if (hour12 < 1 || hour12 > 12 || minute > 59 || second > 59) return null
  const mer = match[4]!.toUpperCase()
  let hour = hour12 % 12
  if (mer === 'PM') hour += 12
  return { hour, minute, second }
}

/**
 * Calendar date `MM/DD/YYYY` + 12-hour `hh:mm AM/PM` as a UTC instant.
 * Empty date or empty clock → omit (null). Do not apply clinic zone.
 */
export function composeUtcAppointmentInstant(dateRaw: unknown, timeRaw: unknown): Date | null {
  if (typeof dateRaw !== 'string' || typeof timeRaw !== 'string') return null
  const dateTrim = dateRaw.trim()
  const timeTrim = timeRaw.trim()
  if (dateTrim.length === 0 || timeTrim.length === 0) return null
  const dateMatch = US_DATE.exec(dateTrim)
  if (dateMatch == null) return null
  const clock = parseTwelveHourClockToUtcParts(timeTrim)
  if (clock == null) return null
  return utcFromParts(
    Number.parseInt(dateMatch[3]!, 10),
    Number.parseInt(dateMatch[1]!, 10),
    Number.parseInt(dateMatch[2]!, 10),
    clock.hour,
    clock.minute,
    clock.second,
  )
}

/**
 * Bare CSV datetimes are UTC (architecture §1). `new Date(naive)` is UTC on
 * Fargate and local in US tests — always append Z when the string has no zone.
 * Also accepts US `MM/DD/YYYY` and `MM/DD/YYYY HH:MM:SS` (24-hour naive).
 */
export function parseNaiveUtcDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const trimmed = v.trim()
  if (trimmed.length === 0) return null
  if (/[zZ]$/.test(trimmed) || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return parseIsoDateTime(trimmed)
  }
  const us24 = US_DATE_24H.exec(trimmed)
  if (us24 != null) {
    return utcFromParts(
      Number.parseInt(us24[3]!, 10),
      Number.parseInt(us24[1]!, 10),
      Number.parseInt(us24[2]!, 10),
      Number.parseInt(us24[4]!, 10),
      Number.parseInt(us24[5]!, 10),
      us24[6] != null ? Number.parseInt(us24[6]!, 10) : 0,
    )
  }
  const usDate = US_DATE.exec(trimmed)
  if (usDate != null) {
    return utcFromParts(
      Number.parseInt(usDate[3]!, 10),
      Number.parseInt(usDate[1]!, 10),
      Number.parseInt(usDate[2]!, 10),
    )
  }
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T')
  return parseIsoDateTime(`${normalized}Z`)
}

const EHR_UPDATED_AT_KEYS = ['updated_at', 'modified_at', 'modified_on'] as const
const EHR_CREATED_AT_KEYS = ['created_at', 'created_on', 'inserted_at'] as const

const FEED_UPDATED_AT_KEYS = [
  'patient_updated_at',
  'appointment_updated_at',
  'sale_updated_at',
  'sale_item_updated_at',
  'item_updated_at',
  'line_item_updated_at',
  'payment_updated_at',
  'refund_updated_at',
  'adjustment_updated_at',
] as const

const FEED_CREATED_AT_KEYS = [
  'patient_created_at',
  'appointment_created_at',
  'sale_created_at',
  'sale_item_created_at',
  'item_created_at',
  'line_item_created_at',
  'payment_created_at',
  'refund_created_at',
  'adjustment_created_at',
] as const

/** Vendor record last-updated; excluded from dedup hash recipes. */
export function parseEhrUpdatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of EHR_UPDATED_AT_KEYS) {
    const parsed = parseIsoDateTime(payload[key])
    if (parsed) return parsed
  }
  return null
}

/** Vendor record creation time; excluded from dedup hash recipes. */
export function parseEhrCreatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of EHR_CREATED_AT_KEYS) {
    const parsed = parseIsoDateTime(payload[key])
    if (parsed) return parsed
  }
  return null
}

export function applyEhrTimestamps(
  payload: Record<string, unknown>,
  out: { ehrCreatedAt?: Date | null; ehrUpdatedAt?: Date | null },
): void {
  const created = parseEhrCreatedAt(payload)
  const updated = parseEhrUpdatedAt(payload)
  if (created) out.ehrCreatedAt = created
  if (updated) out.ehrUpdatedAt = updated
}

export function parseFeedEhrUpdatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of FEED_UPDATED_AT_KEYS) {
    const parsed = parseNaiveUtcDateTime(payload[key])
    if (parsed) return parsed
  }
  return parseEhrUpdatedAt(payload)
}

export function parseFeedEhrCreatedAt(payload: Record<string, unknown>): Date | null {
  for (const key of FEED_CREATED_AT_KEYS) {
    const parsed = parseNaiveUtcDateTime(payload[key])
    if (parsed) return parsed
  }
  return parseEhrCreatedAt(payload)
}

export function applyFeedEhrTimestamps(
  payload: Record<string, unknown>,
  out: { ehrCreatedAt?: Date | null; ehrUpdatedAt?: Date | null },
): void {
  const created = parseFeedEhrCreatedAt(payload)
  const updated = parseFeedEhrUpdatedAt(payload)
  if (created) out.ehrCreatedAt = created
  if (updated) out.ehrUpdatedAt = updated
}
