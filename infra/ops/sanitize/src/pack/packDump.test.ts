import { createHash } from 'node:crypto'
import { PassThrough, Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { signedDetermination } from '../testSetup/signedDetermination.js'
import type { SqlConn } from '../sqlConn.js'
import { packDump, type DumpStream } from './packDump.js'
import { mysqlDefaultsFile } from '../mysqlDefaults.js'

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const loaded = loadMap(mapPath)
const determinationPath = signedDetermination(loaded.mapSha256, loaded.map.map_version)

function conn(): SqlConn {
  return {
    host: 'clone.example',
    query: async () => [
      { name: 'express_session' },
      { name: '_sanitize_idmap' },
      { name: 'typeorm_migrations' },
    ],
  }
}

function collect() {
  const files = new Map<string, Buffer>()
  return {
    files,
    putBody: async (key: string, body: Readable) => {
      const chunks: Buffer[] = []
      for await (const chunk of body) chunks.push(Buffer.from(chunk))
      files.set(key, Buffer.concat(chunks))
    },
  }
}

describe('packDump', () => {
  it('refuses a failed smoke or a determination mismatch before spawning', async () => {
    let spawned = 0
    const base = {
      conn: conn(),
      map: loaded.map,
      mapSha256: loaded.mapSha256,
      determinationPath,
      runId: '20261028-abcd1234',
      cloneId: 'quiver-sanitize-20261028-abcd1234',
      cloneKind: 'clone' as const,
      source: 'prod-clone' as const,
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
        spawned += 1
        return Readable.from(['SELECT 1;\n'])
      },
    }
    await expect(packDump({ ...base, smoke: 'fail' })).rejects.toThrow(/smoke is not pass/)
    expect(spawned).toBe(0)
    await expect(
      packDump({ ...base, smoke: 'pass', mapSha256: `${'0'.repeat(63)}1` }),
    ).rejects.toThrow(/no determination/)
    expect(spawned).toBe(0)
    await expect(
      packDump({ ...base, smoke: 'pass', map: { ...loaded.map, map_version: 4 } }),
    ).rejects.toThrow(/no determination/)
    expect(spawned).toBe(0)
  })

  it('streams the dump and writes the ten manifest keys', async () => {
    const sink = collect()
    const spawnedArgs: string[] = []
    const previousCa = process.env.DB_SSL_CA_PATH
    process.env.DB_SSL_CA_PATH = '/opt/aws-rds/global-bundle.pem'
    let manifest
    try {
      manifest = await packDump({
        conn: conn(),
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
        spawnDump: (argv) => {
          spawnedArgs.push(...argv)
          return Readable.from(["INSERT INTO t VALUES ('DEFINER=');\n"])
        },
        putBody: sink.putBody,
      })
      expect(Object.keys(manifest)).toEqual([
        'run_id',
        'map_version',
        'map_sha256',
        'sanitizer_commit',
        'clone_id',
        'clone_kind',
        'as_of',
        'smoke',
        'source',
        'sha256',
        'edge_cases',
        'quarantine_hashes',
        'phase_timings',
      ])
      expect(manifest.source).toBe('prod-clone')
      const gzip = sink.files.get('packs/20261028-abcd1234.sql.gz')
      expect(gzip).toBeDefined()
      expect(
        createHash('sha256')
          .update(gzip ?? Buffer.alloc(0))
          .digest('hex'),
      ).toBe(manifest.sha256)
      const written = JSON.parse(
        sink.files.get('packs/20261028-abcd1234.manifest.json')?.toString('utf8') ?? '{}',
      ) as Record<string, unknown>
      expect(Object.keys(written)).toEqual(Object.keys(manifest))
      expect(written.smoke).toBe('pass')
      expect(spawnedArgs.join(' ')).not.toContain('secret-value')
      expect(spawnedArgs.some((arg) => arg.startsWith('--password='))).toBe(false)
      expect(spawnedArgs.some((arg) => arg.startsWith('--defaults-extra-file='))).toBe(true)
      expect(spawnedArgs).toContain('--ssl-mode=VERIFY_CA')
      expect(spawnedArgs).toContain('--ssl-ca=/opt/aws-rds/global-bundle.pem')
    } finally {
      if (previousCa === undefined) delete process.env.DB_SSL_CA_PATH
      else process.env.DB_SSL_CA_PATH = previousCa
    }
  })

  it('passes the server port to mysqldump when one is set and omits it otherwise', async () => {
    const seen: string[][] = []
    const common = {
      conn: conn(),
      map: loaded.map,
      mapSha256: loaded.mapSha256,
      determinationPath,
      smoke: 'pass',
      runId: '20261028-abcd1234',
      cloneId: 'local',
      cloneKind: 'none' as const,
      source: 'local' as const,
      asOf: '2026-10-28T12:00:00.000Z',
      sanitizerCommit: 'b'.repeat(40),
      spawnDump: (argv: readonly string[]) => {
        seen.push([...argv])
        return Readable.from(['SELECT 1;\n'])
      },
      putBody: collect().putBody,
    }
    await packDump({
      ...common,
      mysql: { host: '127.0.0.1', port: 3307, user: 'u', password: 'pw', database: 'scratch_db' },
    })
    await packDump({
      ...common,
      mysql: { host: '127.0.0.1', user: 'u', password: 'pw', database: 'scratch_db' },
    })
    expect(seen[0]?.join(' ')).toContain('--host 127.0.0.1 --port 3307 --user u')
    expect(seen[2]?.join(' ')).not.toContain('--port')
  })

  it('refuses a pack with no destination before spawning anything', async () => {
    let spawned = 0
    await expect(
      packDump({
        conn: conn(),
        map: loaded.map,
        mapSha256: loaded.mapSha256,
        determinationPath,
        smoke: 'pass',
        runId: '20261028-abcd1234',
        cloneId: 'local',
        cloneKind: 'none',
        source: 'local',
        asOf: '2026-10-28T12:00:00.000Z',
        sanitizerCommit: 'b'.repeat(40),
        mysql: { host: '127.0.0.1', user: 'u', password: 'pw', database: 'scratch_db' },
        spawnDump: () => {
          spawned += 1
          return Readable.from(['SELECT 1;\n'])
        },
      }),
    ).rejects.toThrow(/no destination/)
    expect(spawned).toBe(0)
  })

  it('rejects a newline password before spawning', () => {
    expect(() => mysqlDefaultsFile('secret\nvalue')).toThrow(/newline/)
    expect(() => mysqlDefaultsFile('secret\rvalue')).toThrow(/newline/)
  })

  it('rejects a truncated dump and uploads no manifest (QVR-20-AC9)', async () => {
    const sink = collect()
    const run = packDump({
      conn: conn(),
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
        const stdout = Readable.from(['INSERT INTO t VALUES (1);\n']) as DumpStream
        stdout.exitCode = Promise.resolve(1)
        return stdout
      },
      putBody: sink.putBody,
    })
    await expect(run).rejects.toThrow(/mysqldump exited 1/)
    expect(sink.files.has('packs/20261028-abcd1234.manifest.json')).toBe(false)
  })

  it('rejects when the upload fails before the dump finishes', async () => {
    const hanging = new PassThrough()
    const run = packDump({
      conn: conn(),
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
      spawnDump: () => hanging,
      putBody: () => Promise.reject(new Error('s3 down')),
    })
    await expect(run).rejects.toThrow(/s3 down/)
    expect(hanging.destroyed).toBe(true)
  })
})
