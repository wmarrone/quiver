import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONSENT_APPEND_ONLY_TABLES } from '@quiver/types/consent-append-only'
import mysql, { type Connection } from 'mysql2/promise'
import { gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildRunFinal } from '../audit/auditRecord.js'
import { connectMysql } from '../connectMysql.js'
import { sha256Hex } from '../map/loadMap.js'
import { extractPack } from '../pack/packArchive.js'
import { importMysqlCli } from '../restore/restorePack.js'
import '../testSetup/localOnly.js'
import { transformLocal } from '../local/transformLocal.js'

const sourceDb = 'sanitize_ac_pipeline'
const restoredDb = 'sanitize_ac_restored'
const pepper = 'integration-pepper-value-32b-min'
const asOf = new Date('2026-10-28T12:00:00Z')
const leaks = [
  '0000-00-00',
  '1980-00-00',
  '1980-05-00',
  '1980-02-30',
  '0019-05-12',
  '1980-05-12 01:02:03',
  '1930-06-15',
  '8675309',
]

const tail =
  'semantic_role: operational_metadata\n    identifies: none\n    notes: Fixture column for the local bad-value pipeline.'

const rows = [
  'table: patient\n    class: phi\n    action: keep',
  'table: patient\n    column: id\n    action: keep',
  'table: patient\n    column: date_of_birth\n    action: keep\n    generalize: dob_month_cap90',
  'table: patient\n    column: payload\n    action: keep',
  'table: patient\n    path: payload.note\n    action: scrub_fake\n    fake_format: opaque',
  'table: patient\n    path: payload.bag\n    action: keep\n    shape: numeric_object',
  'table: patient\n    path: payload.born\n    action: keep\n    generalize: dob_month_cap90',
  'table: visit\n    class: phi\n    action: keep',
  'table: visit\n    column: id\n    action: keep',
  'table: visit\n    column: starts_at\n    action: non_phi',
  'table: typeorm_migrations\n    class: safe\n    action: keep',
  'table: express_session\n    class: delete_rows\n    action: delete_rows',
  'table: express_session\n    column: sid\n    action: delete_rows',
  'table: rate_limit_hit\n    class: delete_rows\n    action: delete_rows',
  'table: rate_limit_hit\n    column: bucket\n    action: delete_rows',
  ...CONSENT_APPEND_ONLY_TABLES.flatMap((table) => [
    `table: ${table}\n    class: phi\n    action: keep`,
    `table: ${table}\n    column: id\n    action: keep`,
  ]),
]

function mapYaml(): string {
  const body = rows.map((row) => `  - ${row}\n    ${tail}`).join('\n')
  return `map_version: 6\nentries:\n${body}\n`
}

async function admin(): Promise<Connection> {
  return mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
}

describe('bad values on a seeded database (AC 1, AC 2, AC 3)', () => {
  let conn: Connection
  const outDir = mkdtempSync(join(tmpdir(), 'sanitize-ac-'))
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-ac-map-'))
  const mapPath = join(dir, 'map.yaml')
  const determinationPath = join(dir, 'expert-determination.yaml')

  beforeAll(async () => {
    conn = await admin()
    await conn.query(`DROP DATABASE IF EXISTS \`${sourceDb}\``)
    await conn.query(`DROP DATABASE IF EXISTS \`${restoredDb}\``)
    await conn.query(`CREATE DATABASE \`${sourceDb}\``)
    await conn.query(`USE \`${sourceDb}\``)
    await conn.query('SET SESSION sql_mode = ""')
    await conn.query(
      'CREATE TABLE `patient` (`id` INT NOT NULL PRIMARY KEY, `date_of_birth` DATE NULL, `payload` JSON NULL)',
    )
    await conn.query(
      'CREATE TABLE `visit` (`id` INT NOT NULL PRIMARY KEY, `starts_at` DATETIME NULL)',
    )
    await conn.query(
      'CREATE TABLE `typeorm_migrations` (`timestamp` BIGINT NOT NULL, `name` VARCHAR(255) NOT NULL)',
    )
    await conn.query('CREATE TABLE `express_session` (`sid` VARCHAR(64) NOT NULL PRIMARY KEY)')
    await conn.query('CREATE TABLE `rate_limit_hit` (`bucket` VARCHAR(64) NOT NULL PRIMARY KEY)')
    // The sanitizer relocks the append-only consent tables after every edit, so a
    // clone without them is not a valid input. Stubs are enough: the test only
    // needs the triggers to have something to attach to.
    for (const table of CONSENT_APPEND_ONLY_TABLES) {
      await conn.query(`CREATE TABLE \`${table}\` (\`id\` INT NOT NULL PRIMARY KEY)`)
    }
    await conn.query(
      "INSERT INTO `typeorm_migrations` (`timestamp`, `name`) VALUES (1700000000000, 'Fixture1700000000000')",
    )
    const bad = '{"note":8675309,"bag":{"n":1},"born":"0000-00-00"}'
    const planted: [number, string][] = [
      [1, '0000-00-00'],
      [2, '1980-00-00'],
      [3, '1980-05-00'],
      [4, '1980-02-30'],
      [5, '0019-05-12'],
      [6, '1980-05-12 01:02:03'],
      [7, '1980-05-02'],
      [8, '1930-06-15'],
    ]
    for (const [id, dob] of planted) {
      await conn.query(
        'INSERT INTO `patient` (`id`, `date_of_birth`, `payload`) VALUES (?, ?, ?)',
        [id, dob, id === 1 ? bad : null],
      )
    }
    await conn.query('INSERT INTO `visit` (`id`, `starts_at`) VALUES (1, ?), (2, ?)', [
      '0000-00-00 00:00:00',
      '2020-05-02 03:04:05',
    ])
    const yaml = mapYaml()
    writeFileSync(mapPath, yaml)
    writeFileSync(
      determinationPath,
      [
        'determinations:',
        '  - map_version: 6',
        `    map_sha256: "${sha256Hex(Buffer.from(yaml))}"`,
        '    date: 2026-10-28',
        '    determiner: Draft',
        '    role: privacy officer',
        '    rationale: "Fixture determination for the local bad-value pipeline."',
        '',
      ].join('\n'),
    )
  })

  afterAll(async () => {
    await conn.query(`DROP DATABASE IF EXISTS \`${sourceDb}\``)
    await conn.query(`DROP DATABASE IF EXISTS \`${restoredDb}\``)
    await conn.end()
  })

  it('runs the local pipeline, restores the pack, and keeps the raw values out', async () => {
    const lines: string[] = []
    const writeOut = process.stdout.write.bind(process.stdout)
    const writeErr = process.stderr.write.bind(process.stderr)
    const capture = (chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }
    process.stdout.write = capture as typeof process.stdout.write
    process.stderr.write = capture as typeof process.stderr.write
    let packKey: string | null = null
    try {
      const result = await transformLocal(['--pack-out', outDir], env(), {
        connect: connectMysql,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
        mapPath,
        determinationPath,
        sanitizerCommit: 'b'.repeat(40),
        port: () => Number(process.env.DB_PORT ?? '3306'),
        now: () => asOf,
        populations: {},
        documents: {
          migrations: { head: '1700000000000', names: ['Fixture1700000000000'] },
          columns: { tables: { typeorm_migrations: ['timestamp', 'name'] } },
          commit: null,
        },
      })
      packKey = result.packKey
    } finally {
      process.stdout.write = writeOut
      process.stderr.write = writeErr
    }
    expect(packKey).toBeTruthy()
    const manifestPath = packKey!.replace(/sql\.gz$/, 'manifest.json')
    const packed = readFileSync(packKey!)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      sha256: string
      edge_cases: { column: string; reason_code: string; action: string; rows_affected: number }[]
      quarantine_hashes: { hash: string }[]
      map_version: number
      map_sha256: string
    }
    const unpacked = extractPack(gunzipSync(packed))
    const report = unpacked.report
    const sql = unpacked.sql.toString('utf8')
    const logged = lines.join('')
    for (const leak of leaks) {
      expect(report, leak).not.toContain(leak)
      expect(sql, leak).not.toContain(leak)
      expect(logged, leak).not.toContain(leak)
      expect(JSON.stringify(manifest.edge_cases), leak).not.toContain(leak)
    }
    expect(report).not.toContain('hash')
    expect(report).toContain('dob_unreadable')
    expect(report).toContain('dob_year_out_of_range')
    expect(report).toContain('datetime_unreadable')
    expect(report).toContain('json_value_unreadable')
    expect(report).toContain('"column":"payload"')
    expect(report).not.toContain('payload.note')
    expect(manifest.edge_cases.some((row) => row.rows_affected > 0)).toBe(true)
    expect(manifest.quarantine_hashes.length).toBeGreaterThan(0)
    expect(manifest.quarantine_hashes[0]?.hash).toMatch(/^[0-9a-f]{64}$/)
    const line = buildRunFinal({
      runId: '20261028-abcd1234',
      operatorArn: 'arn:aws:iam::000000000000:role/sanitize-operator',
      asOf: asOf.toISOString(),
      mapVersion: manifest.map_version,
      mapSha256: manifest.map_sha256,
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
      packSha256: manifest.sha256,
      teardown: 'ok',
      quarantineCounts: manifest.edge_cases.map((row) => ({
        column: row.column,
        reason: row.reason_code,
        rows: row.rows_affected,
      })),
      quarantineHashes: manifest.quarantine_hashes.map((row) => ({
        table: 'patient',
        column: 'date_of_birth',
        reason: 'dob_unreadable',
        hash: row.hash,
      })),
    })
    expect(line.event).toBe('run.final')
    expect(JSON.stringify(line)).not.toContain('0000-00-00')
    expect(JSON.stringify(line.quarantine_counts)).toContain('dob_unreadable')
    await conn.query(`CREATE DATABASE \`${restoredDb}\``)
    await importMysqlCli(packKey!, {
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database: restoredDb,
    })
    const sourceRows = await readPatient(conn, sourceDb)
    const restoredRows = await readPatient(conn, restoredDb)
    expect(restoredRows).toEqual(sourceRows)
    expect(restoredRows.find((row) => row.id === 1)?.date_of_birth).toBeNull()
    expect(restoredRows.find((row) => row.id === 5)?.date_of_birth).toBeNull()
    expect(restoredRows.find((row) => row.id === 7)?.date_of_birth).toBe('1980-05-01')
    expect(restoredRows.find((row) => row.id === 8)?.date_of_birth).toBe('1936-01-01')
    const payload = JSON.parse(restoredRows.find((row) => row.id === 1)?.payload ?? 'null') as {
      note: unknown
      bag: { label?: unknown }
      born: unknown
    }
    expect(payload.note).toBeNull()
    expect(payload.born).toBeNull()
    expect(payload.bag.label).toBeUndefined()
    const [helpers] = await conn.query(
      'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE ?',
      [restoredDb, '\\_sanitize\\_%'],
    )
    expect(Number((helpers as { n: number }[])[0]?.n)).toBe(0)
    const [times] = await conn.query(
      `SELECT \`id\`, DATE_FORMAT(\`starts_at\`, '%Y-%m-%d %H:%i:%s') AS starts_at FROM \`${restoredDb}\`.\`visit\` ORDER BY \`id\``,
    )
    expect(times).toEqual([
      { id: 1, starts_at: null },
      { id: 2, starts_at: '2020-05-02 03:04:05' },
    ])
  })
})

function env(): Record<string, string> {
  return {
    SANITIZE_DB_HOST: process.env.DB_HOST ?? '127.0.0.1',
    SANITIZE_DB_USER: process.env.DB_USER ?? 'root',
    SANITIZE_DB_PASSWORD: process.env.DB_PASSWORD ?? 'root',
    SANITIZE_DATABASE: sourceDb,
    SANITIZE_LOCAL_PEPPER: pepper,
  }
}

async function readPatient(
  conn: Connection,
  database: string,
): Promise<{ id: number; date_of_birth: string | null; payload: string | null }[]> {
  const [rows] = await conn.query(
    `SELECT \`id\`, DATE_FORMAT(\`date_of_birth\`, '%Y-%m-%d') AS date_of_birth, CAST(\`payload\` AS CHAR) AS payload FROM \`${database}\`.\`patient\` ORDER BY \`id\``,
  )
  return rows as { id: number; date_of_birth: string | null; payload: string | null }[]
}
