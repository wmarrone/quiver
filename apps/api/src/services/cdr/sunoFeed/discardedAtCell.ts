import { parseNaiveUtcDateTime } from '../../../cdr/adapters/suno/sunoEhrTimestamps'

/** Empty → present null. Nonempty unparseable → omit (caller must error the row). */
export function projectDiscardedAtCell(raw: string): { ok: true; value: Date | null } | { ok: false } {
  if (raw.length === 0) return { ok: true, value: null }
  const parsed = parseNaiveUtcDateTime(raw)
  if (parsed == null) return { ok: false }
  return { ok: true, value: parsed }
}

export function isFeedProjectError(
  row: object,
): row is { error: 'discarded_at' } {
  return 'error' in row && (row as { error?: unknown }).error === 'discarded_at'
}
