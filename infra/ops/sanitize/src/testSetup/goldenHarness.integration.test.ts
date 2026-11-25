import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql, { type Connection } from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { goldenSeed } from '../../ci/goldenSeed.js'
import { connectMysql } from '../connectMysql.js'
import { readMysqldumpVersion } from '../isolate/preflight.js'
import { loadMap } from '../map/loadMap.js'
import { MAX_WORKERS } from '../parallel/pool.js'
import { sanitizeConnection, type SanitizeResult } from '../sanitizeConnection.js'
import { CrossWorkerRecorder, crossWorkerViolations } from './crossWorker.js'
import { signedDetermination } from './signedDetermination.js'

// QVR-256 golden. Runs with the migrated-schema job (SANITIZE_REAL_SCHEMA=1). The artifact is
// captured on unchanged behavior and then compared on every later commit. A red result is never
// fixed by editing the artifact. Refresh is local only: SANITIZE_GOLDEN_REFRESH=1 with CI unset.
const enabled = process.env.SANITIZE_REAL_SCHEMA === '1'
const artifactPath = fileURLToPath(new URL('./golden/qvr256.golden.json', import.meta.url))
const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const AS_OF = new Date('2026-10-28T12:00:00Z')
const SMALL_PAGE = 3
// DATETIME defaults and ON UPDATE CURRENT_TIMESTAMP follow the session zone. Pin it to UTC so a
// laptop and CI hash the same bytes. The clock is the as-of instant, frozen.
const UTC_CLOCK = ["SET time_zone = '+00:00'", 'SET TIMESTAMP = 1793188800'] as const

async function freeze(query: (sql: string) => Promise<unknown>): Promise<void> {
  for (const sql of UTC_CLOCK) await query(sql)
}

interface GoldenEntry {
  fingerprint: string
  dump_sha256: string
  json_key_drops: unknown
}

interface GoldenFile {
  default: GoldenEntry
  small_pages: GoldenEntry
}

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

function target() {
  return {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME'),
  }
}

async function admin(): Promise<Connection> {
  return mysql.createConnection({
    ...target(),
    timezone: 'Z',
    dateStrings: ['DATE'],
    multipleStatements: true,
  })
}

/** One hash over every base table outside the `_sanitize_` helpers, rows ordered by id when there is one. */
async function fingerprintAll(
  conn: Connection,
): Promise<{ overall: string; tables: Record<string, string> }> {
  const [tables] = await conn.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND TABLE_NAME NOT LIKE '\\_sanitize\\_%' ORDER BY TABLE_NAME",
  )
  const overall = createHash('sha256')
  const perTable: Record<string, string> = {}
  for (const row of tables as { name?: string; TABLE_NAME?: string }[]) {
    const name = String(row.name ?? row.TABLE_NAME)
    const [cols] = await conn.query(
      'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      [name],
    )
    const names = (cols as { name?: string; COLUMN_NAME?: string }[]).map((c) =>
      String(c.name ?? c.COLUMN_NAME),
    )
    const order = names.includes('id')
      ? 'ORDER BY `id`'
      : `ORDER BY ${names.map((n) => `\`${n}\``).join(', ')}`
    const [rows] = await conn.query(`SELECT * FROM \`${name}\` ${order}`)
    const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
    perTable[name] = digest
    overall.update(`${name}:${digest};`)
  }
  return { overall: overall.digest('hex'), tables: perTable }
}

interface Outcome extends GoldenEntry {
  tables: Record<string, string>
}

async function runPepper(
  pepper: string,
  runId: string,
  options: { pageSize?: number; workers?: number; recorder?: CrossWorkerRecorder } = {},
): Promise<Outcome> {
  const conn = await admin()
  try {
    await goldenSeed(conn)
  } finally {
    await conn.end()
  }
  const loaded = loadMap(mapPath)
  const outDir = join(
    mkdtempSync(join(process.env.SANITIZE_PACK_OUT ?? tmpdir(), 'golden-')),
    runId,
  )
  const result: SanitizeResult = {
    jsonWalkMs: 0,
    smoke: 'not_run',
    packKey: null,
    packSha256: null,
  }
  const open = await connectMysql(target())
  try {
    // The run's own session clock is frozen, so ON UPDATE timestamps match from run to run.
    await freeze((sql) => open.query(sql))
    await sanitizeConnection(
      open,
      {
        runId,
        asOf: AS_OF,
        source: 'local',
        mapPath,
        determinationPath: signedDetermination(loaded.mapSha256, loaded.map.map_version),
        mysqldumpVersion: readMysqldumpVersion,
        getPepper: async () => pepper,
        sanitizerCommit: '0'.repeat(40),
        clone: { id: 'local', kind: 'none' },
        mysql: target(),
        pack: { kind: 'file', outDir },
        ...(options.pageSize === undefined ? {} : { pageSize: options.pageSize }),
        ...(options.workers === undefined
          ? {}
          : {
              pool: {
                workers: options.workers,
                // Each worker keeps the same frozen clock, so ON UPDATE timestamps still match.
                connect: async () => {
                  const worker = await connectMysql(target())
                  await freeze((sql) => worker.query(sql))
                  return options.recorder?.wrap(worker) ?? worker
                },
                onUnit: options.recorder?.onUnit,
              },
            }),
      },
      result,
    )
  } finally {
    await open.close()
  }
  const after = await admin()
  try {
    const printed = await fingerprintAll(after)
    return {
      fingerprint: printed.overall,
      tables: printed.tables,
      // The gzip wrapper carries the platform in its header, so the comparable bytes are the
      // uncompressed pack: the report frame and dump.sql.
      dump_sha256: createHash('sha256')
        .update(gunzipSync(readFileSync(result.packKey ?? '')))
        .digest('hex'),
      json_key_drops: result.jsonKeyDrops ?? [],
    }
  } finally {
    await after.end()
  }
}

function entryOf(outcome: Outcome): GoldenEntry {
  return {
    fingerprint: outcome.fingerprint,
    dump_sha256: outcome.dump_sha256,
    json_key_drops: outcome.json_key_drops,
  }
}

/** Local refresh only. CI never calls this. A second run, another pepper, and the serial page size. */
async function refreshArtifact(small: Outcome): Promise<void> {
  if (process.env.CI) throw new Error('golden refresh is refused in CI')
  const again = await runPepper('p'.repeat(32), '20261028-a1b2c3d2', {
    pageSize: SMALL_PAGE,
    workers: MAX_WORKERS,
  })
  expect(again.dump_sha256).toBe(small.dump_sha256)
  expect(again.fingerprint).toBe(small.fingerprint)
  expect(again.tables).toEqual(small.tables)
  const other = await runPepper('q'.repeat(32), '20261028-a1b2c3d3', {
    pageSize: SMALL_PAGE,
    workers: MAX_WORKERS,
  })
  expect(other.fingerprint).not.toBe(small.fingerprint)
  const serial = await runPepper('p'.repeat(32), '20261028-a1b2c3d1')
  const file: GoldenFile = { default: entryOf(serial), small_pages: entryOf(small) }
  writeFileSync(artifactPath, `${JSON.stringify(file, null, 2)}\n`)
}

describe.skipIf(!enabled)('QVR-256 golden', () => {
  it('matches the small-page artifact with every worker running', async () => {
    const recorder = new CrossWorkerRecorder()
    const run = await runPepper('p'.repeat(32), '20261028-a1b2c3d4', {
      pageSize: SMALL_PAGE,
      workers: MAX_WORKERS,
      recorder,
    })
    expect(crossWorkerViolations(recorder)).toEqual([])
    expect(new Set(recorder.units().map((unit) => unit.worker)).size).toBe(MAX_WORKERS)
    expect([...new Set(recorder.units().map((unit) => unit.phase))].sort()).toEqual([
      'assign',
      'json_writes',
      'remap',
    ])
    expect(recorder.statements().some((sql) => sql.startsWith('SELECT SUM('))).toBe(true)
    if (process.env.SANITIZE_GOLDEN_REFRESH === '1') await refreshArtifact(run)
    const committed = JSON.parse(readFileSync(artifactPath, 'utf8')) as GoldenFile
    expect(entryOf(run)).toEqual(committed.small_pages)
  })
})
