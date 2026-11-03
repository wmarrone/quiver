import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fixtureAddendumPin } from './badValues/addendum.js'
import { FIXTURE_IMAGE_DOCUMENTS, rowsFor, writeFixtureDir } from './pipelineFixture.js'
import {
  sanitizeConnection,
  type PipelineConn,
  type SanitizeOpts,
  type SanitizeResult,
} from './sanitizeConnection.js'

const runId = '20261028-abcd1234'

function fakeConn(): PipelineConn & { sql: string[]; params: unknown[][] } {
  const sql: string[] = []
  const params: unknown[][] = []
  return {
    sql,
    params,
    host: '127.0.0.1',
    query: async (statement, values) => {
      sql.push(statement)
      params.push([...(values ?? [])])
      return [rowsFor(statement, values ?? [], 'server-1'), []]
    },
    streamQuery: async function* streamQuery() {},
  }
}

function freshResult(): SanitizeResult {
  return { jsonWalkMs: 0, smoke: 'not_run', packKey: null, packSha256: null }
}

function baseOpts(overrides: Partial<SanitizeOpts> = {}): SanitizeOpts {
  const paths = writeFixtureDir()
  return {
    runId,
    asOf: new Date('2026-10-28T12:00:00Z'),
    source: 'local',
    mapPath: paths.mapPath,
    determinationPath: paths.determinationPath,
    mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
    getPepper: async () => 'p'.repeat(32),
    populations: { '000': 100 },
    sanitizerCommit: 'b'.repeat(40),
    clone: { id: 'local', kind: 'none' },
    mysql: { host: '127.0.0.1', user: 'u', password: 'pw', database: 'scratch_db' },
    pack: { kind: 'file', outDir: join(mkdtempSync(join(tmpdir(), 'sanitize-sc-')), 'out') },
    spawnDump: () => Readable.from(['CREATE TABLE t (id INT);\n']),
    documents: FIXTURE_IMAGE_DOCUMENTS,
    ...overrides,
  }
}

describe('sanitizeConnection (QVR-121 A1)', () => {
  it('writes a labelled local pack to files and tags the watermark local', async () => {
    const opts = baseOpts()
    const conn = fakeConn()
    const result = freshResult()
    await sanitizeConnection(conn, opts, result)
    const outDir = opts.pack.kind === 'file' ? opts.pack.outDir : ''
    expect(readdirSync(outDir).sort()).toEqual([
      `local-${runId}.manifest.json`,
      `local-${runId}.sql.gz`,
    ])
    expect(statSync(outDir).mode & 0o777).toBe(0o700)
    const packPath = join(outDir, `local-${runId}.sql.gz`)
    expect(statSync(packPath).mode & 0o777).toBe(0o600)
    const manifest = JSON.parse(
      readFileSync(join(outDir, `local-${runId}.manifest.json`), 'utf8'),
    ) as Record<string, unknown>
    expect(manifest.source).toBe('local')
    expect(manifest.clone_kind).toBe('none')
    expect(manifest.sha256).toBe(createHash('sha256').update(readFileSync(packPath)).digest('hex'))
    expect(gunzipSync(readFileSync(packPath)).toString('utf8')).toContain('CREATE TABLE')
    expect(result).toMatchObject({ smoke: 'pass', packKey: packPath, packSha256: manifest.sha256 })
    const watermark = conn.sql.findIndex((sql) =>
      sql.includes('INSERT INTO `_sanitize_clone_watermark`'),
    )
    expect(conn.params[watermark]?.[1]).toBe('local')
  })

  it('stops after coverage without reading the pepper or writing anything', async () => {
    let peppers = 0
    const opts = baseOpts({
      stopAfter: 'coverage',
      getPepper: async () => {
        peppers += 1
        return 'p'.repeat(32)
      },
    })
    const conn = fakeConn()
    const result = freshResult()
    await sanitizeConnection(conn, opts, result)
    expect(peppers).toBe(0)
    expect(result.smoke).toBe('not_run')
    expect(result.packKey).toBeNull()
    expect(conn.sql.some((sql) => /^(INSERT|UPDATE|DELETE|CREATE)/.test(sql))).toBe(false)
    const outDir = opts.pack.kind === 'file' ? opts.pack.outDir : ''
    expect(existsSync(outDir)).toBe(false)
  })

  it('keeps the prod-clone label and the bucket key for the s3 pack kind', async () => {
    const keys: string[] = []
    const opts = baseOpts({
      source: 'prod-clone',
      addendumPin: fixtureAddendumPin(),
      clone: { id: `quiver-sanitize-${runId}`, kind: 'clone' },
      pack: {
        kind: 's3',
        s3: {} as never,
        bucket: 'packs',
        kmsKeyId: 'alias/central',
        putBody: async (key, body) => {
          keys.push(key)
          for await (const _chunk of body) {
            /* drain */
          }
        },
      },
    })
    const conn = fakeConn()
    const result = freshResult()
    await sanitizeConnection(conn, opts, result)
    expect(keys).toEqual([`packs/${runId}.sql.gz`, `packs/${runId}.manifest.json`])
    expect(result.packKey).toBe(`packs/${runId}.sql.gz`)
    const watermark = conn.sql.findIndex((sql) =>
      sql.includes('INSERT INTO `_sanitize_clone_watermark`'),
    )
    expect(conn.params[watermark]?.[1]).toBe('prod-clone')
  })

  it('refuses to overwrite an existing local pack and leaves it untouched', async () => {
    const opts = baseOpts()
    await sanitizeConnection(fakeConn(), opts, freshResult())
    const outDir = opts.pack.kind === 'file' ? opts.pack.outDir : ''
    const packPath = join(outDir, `local-${runId}.sql.gz`)
    const before = readFileSync(packPath)
    await expect(sanitizeConnection(fakeConn(), opts, freshResult())).rejects.toThrow()
    expect(readFileSync(packPath).equals(before)).toBe(true)
  })

  it('rethrows a migration read that is not a missing table', async () => {
    const conn = fakeConn()
    const query = conn.query
    conn.query = async (statement, values) => {
      if (statement.includes('SELECT `name`, `timestamp` FROM `typeorm_migrations`')) {
        throw new Error('denied')
      }
      return query(statement, values)
    }
    await expect(
      sanitizeConnection(conn, baseOpts({ stopAfter: 'coverage' }), freshResult()),
    ).rejects.toThrow(/denied/)
  })

  it('records a safe column the baked document does not list', async () => {
    const paths = writeFixtureDir(`
  - table: org
    class: safe
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Safe table whose live column is not in the document.
`)
    const conn = fakeConn()
    const query = conn.query
    conn.query = async (statement, values) => {
      if (
        statement.includes('INFORMATION_SCHEMA.COLUMNS') ||
        statement.includes('INFORMATION_SCHEMA.TABLES')
      ) {
        return [rowsFor(statement, values ?? [], 'server-1', false, true), []]
      }
      return query(statement, values)
    }
    await expect(
      sanitizeConnection(
        conn,
        baseOpts({
          stopAfter: 'coverage',
          mapPath: paths.mapPath,
          determinationPath: paths.determinationPath,
          documents: {
            ...FIXTURE_IMAGE_DOCUMENTS,
            columns: { tables: { org: ['id'] } },
          },
        }),
        freshResult(),
      ),
    ).rejects.toThrow(/safe_column_unknown/)
  })
})
