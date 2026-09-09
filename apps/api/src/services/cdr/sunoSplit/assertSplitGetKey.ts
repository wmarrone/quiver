import { SUNO_ARCHIVE_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'

/** Split-prefix Get only. Shared by Sage concat and the feed walker. */
export function assertSplitGetKey(key: string): void {
  if (key.startsWith(SUNO_ARCHIVE_PREFIX)) {
    throw new Error(`file-relay: refuse Get of archive key=${key}`)
  }
  if (!key.startsWith(SUNO_SPLIT_PREFIX)) {
    throw new Error(`file-relay: Get is split-prefix only key=${key}`)
  }
}
