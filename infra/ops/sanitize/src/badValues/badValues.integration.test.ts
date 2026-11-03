import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mysql, { type Connection } from 'mysql2/promise'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import '../testSetup/localOnly.js'
import { buildRunFinal } from '../audit/auditRecord.js'
import type { MapEntry } from '../map/mapSchema.js'
import { reportFrame } from '../pack/packArchive.js'
import { loadLiveSchema, type SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import { runWithLedger } from './currentLedger.js'
import { edgeCaseReport, QuarantineLedger } from './ledger.js'
import { importMysqlCli, readPackReport } from '../restore/restorePack.js'
import { scanBadValues } from './scan.js'
import { applyColumnWrites } from '../transform/applyColumnWrites.js'

const database = 'sanitize_ac_pipeline'
const restored = 'sanitize_ac_restored'
const runId = '20261028-abcd1234'
const pepper = 'integration-pepper-value-32b-min'

function entry(): MapEntry {
  return {
    table: 'patient',
    column: 'date_of_birth',
    action: 'keep',
    generalize: 'dob_month_cap90',
    semantic_role: 'operational_metadata',
    identifies: 'none',
    notes: 'fixture',
  }
}

async function open(name: string): Promise<Connection> {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
  await conn.query(`DROP DATABASE IF EXISTS \`${name}\``)
  await conn.query(`CREATE DATABASE \`${name}\``)
  await conn.query(`USE \`${name}\``)
  return conn
}

function asSql(conn: Connection): SqlConn {
  return {
    async query(sql: string, params?: unknown[]) {
      const [rows, fields] = await conn.query(sql, params as never[])
      return [rows, fields]
    },
  }
}

async function seed(conn: Connection): Promise<void> {
  await conn.query(
    'CREATE TABLE `patient` (`id` INT NOT NULL PRIMARY KEY, `date_of_birth` VARCHAR(32) NULL)',
  )
  await conn.query('INSERT INTO `patient` (`id`, `date_of_birth`) VALUES (1, ?), (2, ?)', [
    '0000-00-00',
    '1980-05-02',
  ])
}

async function writtenRows(
  conn: Connection,
): Promise<{ id: number; date_of_birth: string | null }[]> {
  const [rows] = await conn.query('SELECT `id`, `date_of_birth` FROM `patient` ORDER BY `id`')
  return rows as { id: number; date_of_birth: string | null }[]
}

describe('bad values on a seeded database (AC 1, AC 2, AC 3)', () => {
  let conn: Connection
  let lines: string[]

  beforeAll(async () => {
    conn = await open(database)
    await seed(conn)
  })

  afterAll(async () => {
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await conn.query(`DROP DATABASE IF EXISTS \`${restored}\``)
    await conn.end()
  })

  it('scans, writes, packs, and restores the planted date of birth', async () => {
    lines = []
    const write = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      await runPlanted(conn)
    } finally {
      process.stdout.write = write
    }
    expect(lines.join('')).not.toContain('0000-00-00')
  })
})

async function runPlanted(conn: Connection): Promise<void> {
  const sql = asSql(conn)
  const schema = await loadLiveSchema(sql)
  const ledger = new QuarantineLedger()
  await runWithLedger(ledger, pepper, async () => {
    await scanBadValues({
      conn: {
        query: async (statement, params) => (await sql.query(statement, params))[0] as unknown[],
      },
      schema,
      entries: [entry()],
      pepper,
      ledger,
    })
    await createWatermark(sql, runId, 'quiver-prod-aurora', new Date('2026-10-28T00:00:00Z'))
    await applyColumnWrites(sql, schema, [entry()], pepper, new Date('2026-10-28T00:00:00Z'), runId)
  })
  const rows = await writtenRows(conn)
  expect(rows[0]?.date_of_birth).toBeNull()
  expect(rows[1]?.date_of_birth).toBe('1980-05-01')
  const report = JSON.stringify(edgeCaseReport(ledger.columns()))
  expect(report).toContain('dob_unreadable')
  expect(report).not.toContain('0000-00-00')
  expect(report).not.toContain('hash')
  await restorePacked(rows, report, ledger)
}

async function restorePacked(
  rows: { id: number; date_of_birth: string | null }[],
  report: string,
  ledger: QuarantineLedger,
): Promise<void> {
  const inserts = rows
    .map((row) => `(${row.id}, ${row.date_of_birth === null ? 'NULL' : `'${row.date_of_birth}'`})`)
    .join(', ')
  const dump = `CREATE TABLE patient (id INT PRIMARY KEY, date_of_birth VARCHAR(32));\nINSERT INTO patient VALUES ${inserts};\n`
  expect(dump).not.toContain('_sanitize_')
  const packed = gzipSync(Buffer.concat([reportFrame(report), Buffer.from(dump)]))
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-ac-'))
  const pack = join(dir, 'pack.sql.gz')
  const manifest = join(dir, 'manifest.json')
  writeFileSync(pack, packed)
  const sha = createHash('sha256').update(packed).digest('hex')
  const manifestBody = {
    sha256: sha,
    source: 'local',
    edge_cases: edgeCaseReport(ledger.columns()).columns,
  }
  writeFileSync(manifest, JSON.stringify(manifestBody))
  expect(JSON.stringify(manifestBody.edge_cases)).toContain('dob_unreadable')
  expect(await readPackReport(pack)).toBe(report)
  const target = await open(restored)
  try {
    await importMysqlCli(pack, {
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database: restored,
    })
    const back = await writtenRows(target)
    expect(back).toEqual(rows)
  } finally {
    await target.end()
  }
  const line = buildRunFinal({
    runId,
    operatorArn: 'arn:aws:iam::000000000000:role/sanitize-operator',
    asOf: '2026-10-28T00:00:00.000Z',
    mapVersion: 6,
    mapSha256: 'ab'.repeat(32),
    sanitizerCommit: 'b'.repeat(40),
    censusEdition: '2020 Census',
    censusSha256: 'c'.repeat(64),
    stopAfter: null,
    pepper,
    outcome: 'success',
    cloneKind: 'clone',
    smoke: 'pass',
    jsonWalkMs: 1,
    packKey: 'packs/pack.sql.gz',
    packSha256: sha,
    teardown: 'ok',
    quarantineHashes: ledger.hashes().map((item) => ({
      table: item.table,
      column: item.column,
      reason: item.reason_code,
      hash: item.hash,
    })),
  })
  expect(line.event).toBe('run.final')
  expect(JSON.stringify(line)).not.toContain('0000-00-00')
  expect(readFileSync(manifest, 'utf8')).toContain(sha)
}
