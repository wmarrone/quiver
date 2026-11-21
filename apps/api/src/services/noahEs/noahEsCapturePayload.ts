import { createHash } from 'node:crypto'
import {
  NOAH_ES_CAPTURE_STRING_CAP_BYTES,
  NOAH_ES_CAPTURE_TOTAL_CAP_BYTES,
} from '../../cdr/adapters/noahEs/noahEsLimits'
import {
  loggedParseRejection,
  type LoggedNoahParseRejection,
} from '../../cdr/adapters/noahEs/noahParseRejection'
import { canonicalizeJson } from '../../cdr/adapters/suno/sunoPatientHashRecipe'

export { NOAH_ES_CAPTURE_STRING_CAP_BYTES, NOAH_ES_CAPTURE_TOTAL_CAP_BYTES }

export const NOAH_ES_CAPTURE_HASH_VERSION = 1

export type NoahEsCappedPayload = {
  value: unknown
  omittedPaths: string[]
  rejections: LoggedNoahParseRejection[]
  /** UTF-8 JSON that was over the whole-capture cap. Hash these bytes; store SQL NULL. */
  refusedJson?: string
}

/**
 * Drop any string over the cap, at any depth, before hashing.
 * The stored document is what gets hashed, so a repeat increments seen_count.
 * Paths are key names only.
 */
export function capNoahEsPayload(value: unknown): NoahEsCappedPayload {
  const omittedPaths: string[] = []
  const rejections: LoggedNoahParseRejection[] = []
  const capped = walk(value, '', omittedPaths, rejections)
  const rawJson = JSON.stringify(capped)
  if (Buffer.byteLength(rawJson, 'utf8') > NOAH_ES_CAPTURE_TOTAL_CAP_BYTES) {
    rejections.push(
      loggedParseRejection('over_capture_total_cap', Buffer.byteLength(rawJson, 'utf8'), rawJson),
    )
    return { value: null, omittedPaths, rejections, refusedJson: rawJson }
  }
  return { value: capped, omittedPaths, rejections }
}

export function hashRefusedCapture(refusedJson: string): { hex: string; hashVersion: number } {
  return {
    hex: createHash('sha256').update(refusedJson).digest('hex'),
    hashVersion: NOAH_ES_CAPTURE_HASH_VERSION,
  }
}

export function hashNoahEsCapture(payload: unknown): { hex: string; hashVersion: number } {
  const body = canonicalizeJson(payload)
  return {
    hex: createHash('sha256').update(JSON.stringify(body)).digest('hex'),
    hashVersion: NOAH_ES_CAPTURE_HASH_VERSION,
  }
}

function walk(
  value: unknown,
  path: string,
  omittedPaths: string[],
  rejections: LoggedNoahParseRejection[],
): unknown {
  if (typeof value === 'string') {
    const bytes = Buffer.byteLength(value, 'utf8')
    if (bytes > NOAH_ES_CAPTURE_STRING_CAP_BYTES) {
      omittedPaths.push(path.length > 0 ? path : '$')
      rejections.push(loggedParseRejection('over_capture_string_cap', bytes, value))
      return null
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => walk(item, `${path}[${index}]`, omittedPaths, rejections))
  }
  if (value != null && typeof value === 'object') {
    const next: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const childPath = path.length === 0 ? key : `${path}.${key}`
      next[key] = walk(child, childPath, omittedPaths, rejections)
    }
    return next
  }
  return value
}
