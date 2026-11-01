import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { signedDetermination } from '../testSetup/signedDetermination.js'
import { packDump, spawnMysqldump } from './packDump.js'
import { startUpload, uploadStream } from './uploadStream.js'

vi.mock('./uploadStream.js', () => ({
  uploadStream: vi.fn(
    async (_client: unknown, _bucket: string, _key: string, body: AsyncIterable<unknown>) => {
      for await (const _chunk of body) {
        /* drain */
      }
    },
  ),
  startUpload: vi.fn((_client: unknown, _bucket: string, _key: string, body: Readable) => ({
    done: (async () => {
      for await (const _chunk of body) {
        /* drain */
      }
    })(),
    abort: async () => {
      body.destroy()
    },
  })),
}))

let spawns = 0

vi.mock('node:child_process', async (importOriginal) => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    spawn: () => {
      spawns += 1
      const stdout = new PassThrough()
      const child = new EventEmitter() as EventEmitter & {
        stdout: PassThrough | null
        stderr: PassThrough
      }
      child.stdout = spawns > 2 ? null : stdout
      child.stderr = new PassThrough()
      const code = spawns > 2 ? 1 : 0
      process.nextTick(() => {
        if (code === 0) stdout.end('CREATE TABLE t (id INT);\n')
        child.emit('close', code)
      })
      return child
    },
  }
})

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const uploaded = loadMap(mapPath)
const determinationPath = signedDetermination(uploaded.mapSha256, uploaded.map.map_version)

describe('pack upload without an injected body', () => {
  it('uploads through the S3 helper when putBody is omitted', async () => {
    const loaded = loadMap(mapPath)
    const manifest = await packDump({
      conn: { host: 'clone.example', query: async () => [{ name: 'express_session' }] },
      map: loaded.map,
      mapSha256: loaded.mapSha256,
      determinationPath,
      smoke: 'pass',
      runId: '20261028-abcd1234',
      cloneId: 'quiver-sanitize-20261028-abcd1234',
      cloneKind: 'clone',
      source: 'prod-clone',
      asOf: '2026-10-28T12:00:00.000Z',
      sanitizerCommit: 'b'.repeat(40),
      bucket: 'packs',
      kmsKeyId: 'alias/central',
      mysql: {
        host: 'clone.example',
        user: 'sanitize',
        password: 'secret-value',
        database: 'quiver_sanitize',
      },
      s3: {} as never,
    })
    expect(manifest.sha256).toMatch(/^[0-9a-f]{64}$/)
    const expected = {
      'run-id': '20261028-abcd1234',
      'map-version': String(loaded.map.map_version),
      'map-sha256': loaded.mapSha256,
      commit: 'b'.repeat(40),
      'clone-kind': 'clone',
      'as-of': '2026-10-28T12:00:00.000Z',
      smoke: 'pass',
      source: 'prod-clone',
    }
    for (const call of [
      vi.mocked(startUpload).mock.calls[0],
      vi.mocked(uploadStream).mock.calls[0],
    ]) {
      const tags = Object.fromEntries((call?.[5] ?? []).map((tag) => [tag.Key, tag.Value]))
      expect(tags).toEqual(expected)
    }
    expect(() => spawnMysqldump(['--version'])).toThrow(/no stdout/)
  })
})
