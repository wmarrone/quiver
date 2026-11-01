function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return null
}

export function guardOptionWeights(value: unknown): unknown {
  if (!isRecord(value)) return null
  const out: Record<string, number | null> = {}
  for (const [key, child] of Object.entries(value)) out[key] = finiteNumber(child)
  return out
}

export function guardSubscales(
  value: unknown,
  allowedKeys: readonly string[] | null,
): Record<string, number | null> {
  if (allowedKeys == null) return {}
  if (!isRecord(value)) return {}
  const allowed = new Set(allowedKeys)
  const out: Record<string, number | null> = {}
  for (const [key, child] of Object.entries(value)) {
    if (!allowed.has(key)) continue
    out[key] = finiteNumber(child)
  }
  return out
}
