/**
 * Closed reason codes. A new code belongs in this list and in the format check.
 * The list test is the format check, not a planted-case list.
 */
export const PIN_REASONS = [
  'pin_behind_api',
  'pin_missing',
  'pin_unresolved',
  'api_deploying',
  'deployed_unreadable',
  'lookup_failed',
  'audit_failed',
  'image_not_pinned',
  'run_id_mismatch',
  'sanitize_run_tag',
  'schema_mismatch',
  'safe_column_unknown',
  'addendum_refused',
] as const

export type PinReason = (typeof PIN_REASONS)[number]

const REASON_SET = new Set<string>(PIN_REASONS)

export function isPinReason(value: string): value is PinReason {
  return REASON_SET.has(value)
}

export function assertKnownReason(value: string): PinReason {
  if (!isPinReason(value)) throw new Error('unknown pin reason')
  return value
}

const HEX_40 = /^[0-9a-f]{40}$/
const HEX_64 = /^[0-9a-f]{64}$/
const RELEASE_TAG = /^v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$/
const REVISION = /^quiver-sanitize:\d+$/
const DIGITS = /^\d+$/

/** Words an audit line or a refusal log may store. Anything else becomes `malformed`. */
export function formatWord(value: string | null | undefined, kind: FormatKind): string {
  if (value === null || value === undefined || value === '') return 'unreadable'
  if (kind === 'reason') return isPinReason(value) ? value : 'malformed'
  if (kind === 'commit' && HEX_40.test(value)) return value
  if (kind === 'tag' && RELEASE_TAG.test(value)) return value
  if (kind === 'digest' && value === `sha256:${value.slice(7)}` && HEX_64.test(value.slice(7))) {
    return value
  }
  if (kind === 'revision' && REVISION.test(value)) return value
  if (kind === 'digits' && DIGITS.test(value)) return value
  if (kind === 'side' && (value === 'unreadable' || value === 'malformed')) return value
  return 'malformed'
}

export type FormatKind = 'reason' | 'commit' | 'tag' | 'digest' | 'revision' | 'digits' | 'side'

export interface Compared {
  reason: string
  pinned_commit: string
  release_tag: string
  digest: string
  deployed_commit: string
  deployed_tag: string
  family: string
  revision: string
  wait_ms: string
}

export function comparedOf(fields: {
  reason: string | null
  pinnedCommit?: string | null
  releaseTag?: string | null
  digest?: string | null
  deployedCommit?: string | null
  deployedTag?: string | null
  family?: string | null
  revision?: string | null
  waitMs?: number | null
}): Compared {
  return {
    reason: formatWord(fields.reason, 'reason'),
    pinned_commit: formatWord(fields.pinnedCommit, 'commit'),
    release_tag: formatWord(fields.releaseTag, 'tag'),
    digest: formatWord(fields.digest, 'digest'),
    deployed_commit: formatWord(fields.deployedCommit, 'commit'),
    deployed_tag: formatWord(fields.deployedTag, 'tag'),
    family:
      fields.family === 'quiver-sanitize'
        ? fields.family
        : fields.family
          ? 'malformed'
          : 'unreadable',
    revision: formatWord(fields.revision, 'digits'),
    wait_ms: formatWord(
      fields.waitMs === undefined || fields.waitMs === null ? null : String(fields.waitMs),
      'digits',
    ),
  }
}
