function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Bare CSV datetimes are UTC (architecture §1). `new Date(naive)` is UTC on
 * Fargate and local in US tests — always append Z when the string has no zone.
 */
export function parseNaiveUtcDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const trimmed = v.trim()
  if (trimmed.length === 0) return null
  if (/[zZ]$/.test(trimmed) || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return parseIsoDateTime(trimmed)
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
  'payment_updated_at',
  'refund_updated_at',
  'adjustment_updated_at',
] as const

const FEED_CREATED_AT_KEYS = [
  'patient_created_at',
  'appointment_created_at',
  'sale_created_at',
  'sale_item_created_at',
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
