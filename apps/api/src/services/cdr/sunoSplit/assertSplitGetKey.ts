import { SUNO_ARCHIVE_PREFIX, SUNO_INBOUND_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'

/** Split-prefix Get only. Shared by Sage concat and the feed walker. */
export function assertSplitGetKey(key: string): void {
  if (key.startsWith(SUNO_ARCHIVE_PREFIX)) {
    throw new Error(`file-relay: refuse Get of archive key=${key}`)
  }
  if (!key.startsWith(SUNO_SPLIT_PREFIX)) {
    throw new Error(`file-relay: Get is split-prefix only key=${key}`)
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
