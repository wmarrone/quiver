import { operationalDetail } from '../log.js'

const PREFIX = 'unmapped json path '
const CODE = 'unmapped_json_path'
const MAX_LENGTH = 200

/**
 * The `run.final.reason` for a JSON path the map does not cover, or undefined for any other error.
 * The path comes from the walk's own message, which never carries a stored value. It is kept only
 * when `operationalDetail` keeps that message, and only when the whole code fits in 200
 * characters. Otherwise the bare code is written. A path is never cut mid-segment.
 */
export function unmappedJsonPathReason(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.message.startsWith(PREFIX)) return undefined
  if (operationalDetail(error.message) !== error.message) return CODE
  const withPath = `${CODE}:${error.message.slice(PREFIX.length)}`
  return withPath.length <= MAX_LENGTH ? withPath : CODE
}
