import { createWriteStream } from 'node:fs'
import { chmod, mkdir, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'

export type PackSuffix = 'sql.gz' | 'manifest.json'

/** Where a prod-clone pack lives in the distribution bucket. */
export function s3PackKey(runId: string, suffix: PackSuffix): string {
  return `packs/${runId}.${suffix}`
}

/** A local pack is named so it can never be mistaken for a prod-clone pack. */
export function localPackName(runId: string, suffix: PackSuffix): string {
  return `local-${runId}.${suffix}`
}

/**
 * Writes a pack body to `outDir` under the key's base name. The directory is 0700 and the file
 * 0600. An existing file is refused, and a failed write leaves nothing behind.
 */
export function fileSink(outDir: string): (key: string, body: Readable) => Promise<void> {
  return async (key, body) => {
    await mkdir(outDir, { recursive: true, mode: 0o700 })
    const path = join(outDir, basename(key))
    try {
      await pipeline(body, createWriteStream(path, { flags: 'wx', mode: 0o600 }))
      await chmod(path, 0o600)
    } catch (error) {
      // An existing file is someone else's pack. Only remove what this call began to write.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        await unlink(path).catch(() => undefined)
      }
      throw error
    }
  }
}
