import {
  encodeSunoPracticeIdSegment,
  SUNO_ARCHIVE_PREFIX,
  SUNO_INBOUND_PREFIX,
  SUNO_SPLIT_PREFIX,
} from '@quiver/types'

/** Split-prefix Get only, bound to the claimed practice path segment. */
export function assertSplitGetKey(key: string, claimedPracticeId: string): void {
  if (key.startsWith(SUNO_ARCHIVE_PREFIX)) {
    throw new Error(`file-relay: refuse Get of archive key=${key}`)
  }
  if (!key.startsWith(SUNO_SPLIT_PREFIX)) {
    throw new Error(`file-relay: Get is split-prefix only key=${key}`)
  }
  if (claimedPracticeId.length === 0) {
    throw new Error(`file-relay: split Get requires a claimed practice id key=${key}`)
  }
  const segment = key.slice(SUNO_SPLIT_PREFIX.length).split('/')[0] ?? ''
  if (segment !== encodeSunoPracticeIdSegment(claimedPracticeId)) {
    throw new Error(`file-relay: split Get practice mismatch key=${key}`)
  }
}

/** Archive-prefix Get for Phase 6a fallback. Never inbound. */
export function assertArchiveGetKey(key: string): void {
  if (key.startsWith(SUNO_INBOUND_PREFIX) || key.startsWith('partners/')) {
    throw new Error(`file-relay: refuse inbound Get key=${key}`)
  }
  if (!key.startsWith(SUNO_ARCHIVE_PREFIX)) {
    throw new Error(`file-relay: archive Get is archive-prefix only key=${key}`)
  }
}
