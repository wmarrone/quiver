import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { signedDetermination } from '../testSetup/signedDetermination.js'
import { connectMysql } from '../connectMysql.js'
import { sanitizeConnection, type SanitizeResult } from '../sanitizeConnection.js'

const enabled = process.env.SANITIZE_REAL_SCHEMA === '1'
const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const signed = loadMap(mapPath)
const determinationPath = signedDetermination(signed.mapSha256, signed.map.map_version)

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

function fresh(): SanitizeResult {
  return { jsonWalkMs: 0, smoke: 'not_run', packKey: null, packSha256: null }
}

async function open() {
  return mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME'),
    timezone: 'Z',
    multipleStatements: false,
  })
}

function asPipeline(conn: Awaited<ReturnType<typeof open>>) {
  return {
    host: '127.0.0.1',
    query: (sql: string, params?: readonly unknown[]) =>
      conn.query(sql, params as never) as Promise<[unknown[], unknown]>,
    streamQuery: async function* streamQuery() {},
    close: () => conn.end(),
  }
}

describe('image schema on a migrated database (QVR-151 R11)', () => {
  it.skipIf(!enabled)('matches the committed documents from the local path', async () => {
    const conn = await connectMysql(target(required('DB_NAME')))
    try {
      await sanitizeConnection(
        conn,
        {
          runId: '20261028-abcd1234',
          asOf: new Date('2026-10-28T12:00:00Z'),
          source: 'local',
          mapPath,
          determinationPath,
          mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
          getPepper: async () => 'p'.repeat(32),
          stopAfter: 'coverage',
          sanitizerCommit: 'b'.repeat(40),
          clone: { id: 'local', kind: 'none' },
          mysql: { host: '127.0.0.1', user: 'root', password: 'pw', database: required('DB_NAME') },
          pack: { kind: 'file', outDir: mkdtempSync(join(tmpdir(), 'schema-local-')) },
        },
        fresh(),
      )
    } finally {
      await conn.close()
    }
  })

  it.skipIf(!enabled)(
    'refuses an extra migration and a timestamp that moves the head',
    async () => {
      const conn = await open()
      try {
        await conn.beginTransaction()
        await conn.query('INSERT INTO `typeorm_migrations` (`timestamp`, `name`) VALUES (?, ?)', [
          1700000000001,
          'OutOfOrder1700000000001',
        ])
        await expect(sanitizeConnection(asPipeline(conn), body(), fresh())).rejects.toThrow(
          /schema_mismatch/,
        )
        await conn.rollback()

        const [headRows] = await conn.query(
          'SELECT `timestamp`, `name` FROM `typeorm_migrations` ORDER BY `timestamp` DESC LIMIT 1',
        )
        const head = (headRows as { timestamp: string; name: string }[])[0]
        expect(head).toBeDefined()
        const next = '9'.repeat(13)
        expect(String(head!.timestamp)).not.toBe(next)
        await conn.beginTransaction()
        await conn.query('UPDATE `typeorm_migrations` SET `timestamp` = ? WHERE `name` = ?', [
          next,
          head!.name,
        ])
        await expect(sanitizeConnection(asPipeline(conn), body(), fresh())).rejects.toThrow(
          /schema_mismatch/,
        )
        await conn.rollback()
      } finally {
        await conn.rollback().catch(() => undefined)
        await conn.end()
      }
    },
  )

  it.skipIf(!enabled)(
    'refuses an unknown safe column before any write on the shared database',
    async () => {
      const source = required('DB_NAME')
      const before = await schemaFingerprint(source)
      await withSchemaCopy(async (scratch) => {
        const conn = await connectMysql(target(scratch))
        try {
          await conn.query('ALTER TABLE `org` ADD COLUMN `qvr151_added` varchar(8) NULL')
          await expect(sanitizeConnection(conn, bodyOn(scratch), fresh())).rejects.toThrow(
            /safe_column_unknown/,
          )
        } finally {
          await conn.close()
        }
      })
      expect(await schemaFingerprint(source)).toEqual(before)
    },
  )

  it.skipIf(!enabled)(
    'refuses a column added after the schema check, without packing or writing the shared database',
    async () => {
      const source = required('DB_NAME')
      const before = await schemaFingerprint(source)
      let dumped = false
      await withSchemaCopy(async (scratch) => {
        const conn = await connectMysql(target(scratch))
        const runId = `20261028-${Date.now().toString(16).slice(-8)}`
        try {
          await expect(
            sanitizeConnection(
              conn,
              {
                ...bodyOn(scratch, runId),
                stopAfter: undefined,
                spawnDump: () => {
                  dumped = true
                  return Readable.from(['CREATE TABLE t (id INT);\n'])
                },
                onSchemaChecked: async () => {
                  await conn.query('ALTER TABLE `org` ADD COLUMN `qvr151_added` varchar(8) NULL')
                },
              },
              fresh(),
            ),
          ).rejects.toThrow(/safe_column_unknown/)
          expect(dumped).toBe(false)
        } finally {
          await conn.close()
        }
      })
      expect(await schemaFingerprint(source)).toEqual(before)
    },
  )

  it.skipIf(!enabled)(
    'fails when an empty database has no migration table, and the generator matches the commit',
    async () => {
      const admin = await mysql.createConnection({
        host: process.env.DB_HOST ?? '127.0.0.1',
        port: Number(process.env.DB_PORT ?? '3306'),
        user: required('DB_USER'),
        password: process.env.DB_PASSWORD ?? '',
        multipleStatements: true,
      })
      await admin.query('DROP DATABASE IF EXISTS quiver_image_schema_empty')
      await admin.query('CREATE DATABASE quiver_image_schema_empty')
      const empty = await mysql.createConnection({
        host: process.env.DB_HOST ?? '127.0.0.1',
        port: Number(process.env.DB_PORT ?? '3306'),
        user: required('DB_USER'),
        password: process.env.DB_PASSWORD ?? '',
        database: 'quiver_image_schema_empty',
      })
      try {
        await expect(sanitizeConnection(asPipeline(empty), body(), fresh())).rejects.toThrow(
          /schema_mismatch/,
        )
      } finally {
        await empty.end()
        await admin.query('DROP DATABASE IF EXISTS quiver_image_schema_empty')
        await admin.end()
      }

      const result = spawnSync(
        'pnpm',
        ['exec', 'tsx', 'src/pin/generateImageSchema.ts', '--check'],
        {
          cwd: fileURLToPath(new URL('../..', import.meta.url)),
          env: process.env,
          encoding: 'utf8',
        },
      )
      expect(result.status).toBe(0)
    },
  )
})

function target(database: string) {
  return {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database,
  }
}

const SCHEMA_COPY = 'quiver_image_schema_after_gate'

function ident(value: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(value)) throw new Error('refusing an unexpected database identifier')
  return value
}

async function admin() {
  return mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    multipleStatements: false,
  })
}

async function schemaFingerprint(database: string): Promise<string> {
  const conn = await admin()
  try {
    const [rows] = await conn.query(
      `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      [database],
    )
    return JSON.stringify(rows)
  } finally {
    await conn.end()
  }
}

/**
 * A private empty copy of the migrated schema, including foreign keys.
 * `CREATE TABLE ... LIKE` drops those keys and the coverage gate then
 * refuses columns the shared database accepts. The shared database is only read.
 */
async function withSchemaCopy(run: (database: string) => Promise<void>): Promise<void> {
  const source = ident(required('DB_NAME'))
  const scratch = ident(SCHEMA_COPY)
  const dir = mkdtempSync(join(tmpdir(), 'schema-copy-'))
  const defaults = join(dir, 'client.cnf')
  writeFileSync(
    defaults,
    [
      '[client]',
      `host=${process.env.DB_HOST ?? '127.0.0.1'}`,
      `port=${process.env.DB_PORT ?? '3306'}`,
      `user=${required('DB_USER')}`,
      `password=${process.env.DB_PASSWORD ?? ''}`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  )
  const conn = await admin()
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${scratch}\``)
    await conn.query(`CREATE DATABASE \`${scratch}\``)
    const dump = spawnSync(
      'mysqldump',
      [
        `--defaults-extra-file=${defaults}`,
        '--no-data',
        '--skip-comments',
        '--set-gtid-purged=OFF',
        '--single-transaction',
        source,
      ],
      { encoding: 'utf8' },
    )
    if (dump.status !== 0) throw new Error(dump.stderr || 'schema copy failed')
    const load = spawnSync('mysql', [`--defaults-extra-file=${defaults}`, scratch], {
      encoding: 'utf8',
      input: dump.stdout,
    })
    if (load.status !== 0) throw new Error(load.stderr || 'schema load failed')
    await conn.query(
      `INSERT INTO \`${scratch}\`.\`typeorm_migrations\` SELECT * FROM \`${source}\`.\`typeorm_migrations\``,
    )
    await run(scratch)
  } finally {
    await conn.query(`DROP DATABASE IF EXISTS \`${scratch}\``).catch(() => undefined)
    await conn.end()
    rmSync(dir, { recursive: true, force: true })
  }
}

function bodyOn(database: string, runId = '20261028-abcd1234') {
  const base = body(runId)
  return { ...base, mysql: { ...base.mysql, database } }
}

function body(runId = '20261028-abcd1234') {
  return {
    runId,
    asOf: new Date('2026-10-28T12:00:00Z'),
    source: 'local' as const,
    mapPath,
    determinationPath,
    mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
    getPepper: async () => 'p'.repeat(32),
    stopAfter: 'coverage' as const,
    sanitizerCommit: 'b'.repeat(40),
    clone: { id: 'local', kind: 'none' as const },
    mysql: {
      host: '127.0.0.1',
      user: 'root',
      password: 'pw',
      database: required('DB_NAME'),
    },
    pack: { kind: 'file' as const, outDir: mkdtempSync(join(tmpdir(), 'schema-stop-')) },
  }
}
