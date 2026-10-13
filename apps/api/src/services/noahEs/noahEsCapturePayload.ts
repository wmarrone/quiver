import { createHash } from 'node:crypto'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../cdr/adapters/noahEs/noahEsLimits'
import { canonicalizeJson } from '../../cdr/adapters/suno/sunoPatientHashRecipe'

export { NOAH_ES_CAPTURE_STRING_CAP_BYTES }

export const NOAH_ES_CAPTURE_HASH_VERSION = 1

export type NoahEsCappedPayload = {
  value: unknown
  omittedPaths: string[]
}

/**
 * Drop any string over the cap, at any depth, before hashing.
 * The stored document is what gets hashed, so a repeat increments seen_count.
 * Paths are key names only.
 */
export function capNoahEsPayload(value: unknown): NoahEsCappedPayload {
  const omittedPaths: string[] = []
  const capped = walk(value, '', omittedPaths)
  return { value: capped, omittedPaths }
}

export function hashNoahEsCapture(payload: unknown): { hex: string; hashVersion: number } {
  const body = canonicalizeJson(payload)
  return {
    hex: createHash('sha256').update(JSON.stringify(body)).digest('hex'),
    hashVersion: NOAH_ES_CAPTURE_HASH_VERSION,
  }
}

function walk(value: unknown, path: string, omittedPaths: string[]): unknown {
  if (typeof value === 'string') {
    if (Buffer.byteLength(value, 'utf8') > NOAH_ES_CAPTURE_STRING_CAP_BYTES) {
      omittedPaths.push(path.length > 0 ? path : '$')
      return null
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => walk(item, `${path}[${index}]`, omittedPaths))
  }
  if (value != null && typeof value === 'object') {
    const next: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const childPath = path.length === 0 ? key : `${path}.${key}`
      next[key] = walk(child, childPath, omittedPaths)
    }
    return next
  }
  return value
}
