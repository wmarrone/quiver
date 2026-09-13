import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import { archiveInboundS3Key, SUNO_INBOUND_PREFIX, isSunoInboundKey } from '@quiver/types'
import { assertNotInboundPut } from './refuseInboundPut'
import { assertArchiveGetKey, assertSplitGetKey } from './assertSplitGetKey'
import type { SunoInboundInboxMeta, SunoInboundObjectMeta, SunoSplitObjectStore } from './sunoSplitPorts'

export function fsObjectVersionId(mtimeMs: number, size: number): string {
  return `${Math.round(mtimeMs)}-${size}`
}

export function resolveFileRelayObjectPath(root: string, key: string): string {
  const posixKey = key.replace(/\\/g, '/')
  if (posixKey.startsWith('/') || posixKey.split('/').includes('..')) {
    throw new Error(`suno-split: invalid object key=${key}`)
  }
  const dest = path.resolve(root, ...posixKey.split('/').filter((part) => part.length > 0))
  const rel = path.relative(root, dest)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`suno-split: key escapes FILE_RELAY_ROOT key=${key}`)
  }
  return dest
}

function toPosixKey(root: string, absPath: string): string {
  return path.relative(root, absPath).split(path.sep).join('/')
}

export function createSunoSplitFsStore(opts: { root: string }): SunoSplitObjectStore {
  if (!path.isAbsolute(opts.root)) {
    throw new Error('suno-split: FILE_RELAY_ROOT must be an absolute path')
  }
  const root = path.resolve(opts.root)

  return {
    async listInboundCsvs(): Promise<SunoInboundObjectMeta[]> {
      const inboundDir = path.join(root, ...SUNO_INBOUND_PREFIX.split('/').filter((p) => p.length > 0))
      let entries: string[]
      try {
        entries = await readdir(inboundDir, { recursive: true })
      } catch (err) {
        const code = err instanceof Error && 'code' in err ? (err as NodeJS.ErrnoException).code : null
        if (code === 'ENOENT') return []
        throw err
      }
      const out: SunoInboundObjectMeta[] = []
      for (const rel of entries) {
        const abs = path.join(inboundDir, rel)
        const st = await stat(abs)
        if (!st.isFile()) continue
        const key = toPosixKey(root, abs)
        if (!isSunoInboundKey(key) || !key.toLowerCase().endsWith('.csv')) continue
        out.push({
          key,
          lastModified: st.mtime,
          size: st.size,
          versionId: fsObjectVersionId(st.mtimeMs, st.size),
        })
      }
      return out
    },

    async listInboundInbox(): Promise<SunoInboundInboxMeta[]> {
      const listed = await this.listInboundCsvs()
      return listed.map((row) => ({
        key: row.key,
        lastModified: row.lastModified,
        size: row.size,
        versionId: row.versionId,
      }))
    },

    async getObjectStream(key: string, versionId: string) {
      if (versionId.length === 0) {
        throw new Error('suno-split: VersionId is required for inbound Get')
      }
      const abs = resolveFileRelayObjectPath(root, key)
      const st = await stat(abs)
      const current = fsObjectVersionId(st.mtimeMs, st.size)
      if (current !== versionId) {
        throw new Error(`suno-split: version mismatch key=${key}`)
      }
      return {
        body: createReadStream(abs),
        contentLength: st.size,
      }
    },

    async getObjectStreamByKey(key: string, claimedPracticeId: string) {
      assertSplitGetKey(key, claimedPracticeId)
      const abs = resolveFileRelayObjectPath(root, key)
      const st = await stat(abs)
      return {
        body: createReadStream(abs),
        contentLength: st.size,
      }
    },

    async getArchiveObjectStreamByKey(key: string) {
      assertArchiveGetKey(key)
      const abs = resolveFileRelayObjectPath(root, key)
      const st = await stat(abs)
      return {
        body: createReadStream(abs),
        contentLength: st.size,
      }
    },

    async putObject(key: string, body: Readable, contentLength: number): Promise<void> {
      assertNotInboundPut(key)
      const abs = resolveFileRelayObjectPath(root, key)
      await mkdir(path.dirname(abs), { recursive: true })
      const dest = createWriteStream(abs)
      await pipeline(body, dest)
      const st = await stat(abs)
      if (st.size !== contentLength) {
        throw new Error(
          `suno-split: put size mismatch key=${key} expected=${contentLength} size=${st.size}`,
        )
      }
    },

    async archiveInboundObject(key: string, versionId: string): Promise<void> {
      if (versionId.length === 0) {
        throw new Error('suno-split: archive versionId is required')
      }
      if (!isSunoInboundKey(key)) {
        throw new Error(`suno-split: archive source is not inbound key=${key}`)
      }
      const destKey = archiveInboundS3Key({ sourceKey: key, versionId })
      const src = resolveFileRelayObjectPath(root, key)
      const dest = resolveFileRelayObjectPath(root, destKey)
      try {
        const st = await stat(src)
        const current = fsObjectVersionId(st.mtimeMs, st.size)
        if (current !== versionId) {
          return
        }
        await mkdir(path.dirname(dest), { recursive: true })
        await copyFile(src, dest)
        const after = await stat(src)
        if (fsObjectVersionId(after.mtimeMs, after.size) === versionId) {
          await unlink(src)
        }
      } catch (err) {
        const code =
          err instanceof Error && 'code' in err ? (err as NodeJS.ErrnoException).code : null
        if (code === 'ENOENT') return
        throw err
      }
    },
  }
}
