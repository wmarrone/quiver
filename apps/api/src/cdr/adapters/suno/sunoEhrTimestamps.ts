function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

const EHR_UPDATED_AT_KEYS = ['updated_at', 'modified_at', 'modified_on'] as const
const EHR_CREATED_AT_KEYS = ['created_at', 'created_on', 'inserted_at'] as const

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
