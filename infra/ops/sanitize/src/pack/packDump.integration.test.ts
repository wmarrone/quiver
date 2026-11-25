import { createHash } from 'node:crypto'
import { readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { signedDetermination } from '../testSetup/signedDetermination.js'
import { packDump } from './packDump.js'

const loaded = loadMap(fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)))
const determinationPath = signedDetermination(loaded.mapSha256, loaded.map.map_version)

function zeros(bytes: number): Readable {
  let left = bytes
  return new Readable({
    read() {
      if (left === 0) {
        this.push(null)
        return
      }
      const size = Math.min(left, 1024 * 1024)
      left -= size
      this.push(Buffer.alloc(size))
    },
  })
}

function largeTempFiles(): string[] {
  return readdirSync(tmpdir()).filter((name) => {
    try {
      return statSync(join(tmpdir(), name)).size > 1024 * 1024
    } catch {
      return false
    }
  })
}

describe('packDump stream (QVR-20-AC1, QVR-20-AC11, QVR-20-AC19)', () => {
  it('gzips a 200 MiB dump without a large temp file and records the ten manifest keys', async () => {
    const before = new Set(largeTempFiles())
    const heapBefore = process.memoryUsage().heapUsed
    let calls = 0
    const files = new Map<string, Buffer>()
    const manifest = await packDump({
      conn: { host: 'clone.example', query: async () => [{ name: '_sanitize_idmap' }] },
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
      spawnDump: () => {
        calls += 1
        return calls === 1
          ? zeros(200 * 1024 * 1024)
          : Readable.from(['CREATE TABLE express_session (id INT);\n'])
      },
      putBody: async (key, body) => {
        const chunks: Buffer[] = []
        for await (const chunk of body) chunks.push(Buffer.from(chunk))
        files.set(key, Buffer.concat(chunks))
      },
    })
    const gzip = files.get('packs/20261028-abcd1234.sql.gz') ?? Buffer.alloc(0)
    expect(gzip.length).toBeLessThan(1024 * 1024)
    expect(createHash('sha256').update(gzip).digest('hex')).toBe(manifest.sha256)
    expect(Object.keys(manifest)).toHaveLength(13)
    expect(process.memoryUsage().heapUsed - heapBefore).toBeLessThan(100 * 1024 * 1024)
    const created = largeTempFiles().filter((name) => !before.has(name))
    expect(created).toEqual([])
  })
})
