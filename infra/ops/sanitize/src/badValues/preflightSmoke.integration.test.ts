import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectMysql } from '../connectMysql.js'
import { sha256Hex } from '../map/loadMap.js'
import { sanitizeConnection, type SanitizeResult } from '../sanitizeConnection.js'
import '../testSetup/localOnly.js'

const database = 'sanitize_class_b_preflight'
const tail =
  'semantic_role: operational_metadata\n    identifies: none\n    notes: Fixture column for the class B preflight.'

const rows = [
  'table: document\n    class: phi\n    action: keep',
  'table: document\n    column: id\n    action: structural_remap\n    remap_format: host_id\n    remap_domain: document_host',
  'table: document\n    column: host_type\n    action: keep',
  'table: patient\n    class: phi\n    action: keep',
  'table: patient\n    column: id\n    action: structural_remap\n    remap_format: surrogate_int',
  'table: parent\n    class: safe\n    action: keep',
  'table: child\n    class: safe\n    action: keep',
  'table: typeorm_migrations\n    class: safe\n    action: keep',
  'table: snap\n    class: phi\n    action: keep',
  'table: snap\n    column: id\n    action: keep',
  'table: snap\n    column: data\n    action: keep',
  'table: snap\n    path: data.bag\n    action: keep\n    shape: numeric_object',
  'table: snap\n    path: data.born\n    action: keep\n    generalize: dob_month_cap90',
]

const waivers = [
  'table: parent\n    column: id\n    reason: Synthetic parent key for the orphan scan.',
  'table: child\n    column: id\n    reason: Synthetic child key for the orphan scan.',
  'table: child\n    column: parent_id\n    reason: Synthetic foreign key for the orphan scan.',
]

function mapYaml(): string {
  const entries = rows.map((row) => `  - ${row}\n    ${tail}`).join('\n')
  const waived = waivers.map((row) => `  - ${row}`).join('\n')
  return `map_version: 6\nentries:\n${entries}\nsafe_table_waivers:\n${waived}\n`
}

async function admin(): Promise<Connection> {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
  await conn.query(`DROP DATABASE IF EXISTS \`${database}\``)
  await conn.query(`CREATE DATABASE \`${database}\``)
  await conn.query(`USE \`${database}\``)
  return conn
}

describe('class B preflight on a seeded database', () => {
  let conn: Connection
  let mapPath = ''
  let determinationPath = ''

  beforeAll(async () => {
    conn = await admin()
    await conn.query('CREATE TABLE `parent` (`id` INT NOT NULL PRIMARY KEY) ENGINE=InnoDB')
    await conn.query(
      'CREATE TABLE `document` (`id` INT NOT NULL PRIMARY KEY, `host_type` INT NOT NULL) ENGINE=InnoDB',
    )
    await conn.query('CREATE TABLE `patient` (`id` INT NOT NULL PRIMARY KEY) ENGINE=InnoDB')
    await conn.query(
      'CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `parent_id` INT NULL, CONSTRAINT `fk_parent` FOREIGN KEY (`parent_id`) REFERENCES `parent` (`id`)) ENGINE=InnoDB',
    )
    await conn.query('CREATE TABLE `snap` (`id` INT NOT NULL PRIMARY KEY, `data` JSON NULL)')
    await conn.query(
      'CREATE TABLE `typeorm_migrations` (`timestamp` BIGINT NOT NULL, `name` VARCHAR(255) NOT NULL)',
    )
    await conn.query(
      "INSERT INTO `typeorm_migrations` (`timestamp`, `name`) VALUES (1700000000000, 'Fixture1700000000000')",
    )
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-class-b-'))
    mapPath = join(dir, 'map.yaml')
    determinationPath = join(dir, 'expert-determination.yaml')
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
        '    rationale: "Fixture determination for the class B preflight."',
        '',
      ].join('\n'),
    )
  })

  afterAll(async () => {
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await conn.end()
  })

  async function preflight(): Promise<SanitizeResult> {
    const opened = await connectMysql({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database,
    })
    const result: SanitizeResult = {
      jsonWalkMs: 0,
      smoke: 'not_run',
      packKey: null,
      packSha256: null,
    }
    try {
      await sanitizeConnection(
        opened,
        {
          runId: '20261028-abcd1234',
          asOf: new Date('2026-10-28T00:00:00Z'),
          source: 'local',
          mapPath,
          determinationPath,
          mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
          getPepper: async () => 'preflight-pepper-value-32bytes',
          sanitizerCommit: 'b'.repeat(40),
          clone: { id: 'local', kind: 'none' },
          mysql: {
            host: '127.0.0.1',
            user: 'root',
            password: 'root',
            database,
          },
          pack: { kind: 'file', outDir: tmpdir() },
          stopAfter: 'preflight',
          documents: {
            migrations: { head: '1700000000000', names: ['Fixture1700000000000'] },
            columns: {
              tables: {
                parent: ['id'],
                child: ['id', 'parent_id'],
                typeorm_migrations: ['timestamp', 'name'],
              },
            },
            commit: null,
          },
        },
        result,
      )
    } finally {
      await opened.close()
    }
    return result
  }

  async function watermarkCount(): Promise<number> {
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
      [database, '_sanitize_clone_watermark'],
    )
    return Number((rows as { n: number }[])[0]?.n ?? 0)
  }

  it('stops on each planted kind the way --stop-after preflight does', async () => {
    await conn.query('DELETE FROM `child`')
    await conn.query('DELETE FROM `document`')
    await conn.query('DELETE FROM `patient`')
    await conn.query('DELETE FROM `snap`')
    await conn.query('INSERT INTO `document` (`id`, `host_type`) VALUES (1, 99)')
    await expect(preflight()).rejects.toThrow(/document\.host_type count=1/)
    expect(await watermarkCount()).toBe(0)
    const [host] = await conn.query('SELECT `host_type` AS host_type FROM `document`')
    expect(host).toEqual([{ host_type: 99 }])
    await conn.query('UPDATE `document` SET `host_type` = 1')
    await conn.query('INSERT INTO `patient` (`id`) VALUES (0)')
    await expect(preflight()).rejects.toThrow(/patient\.id count=1/)
    await conn.query('DELETE FROM `patient`')
    await conn.query('INSERT INTO `patient` (`id`) VALUES (1)')
    await conn.query('SET FOREIGN_KEY_CHECKS = 0')
    for (let id = 1; id <= 1001; id += 1) {
      await conn.query('INSERT INTO `child` (`id`, `parent_id`) VALUES (?, 1)', [id])
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
    await expect(preflight()).rejects.toThrow(/child\.parent_id count=1001/)
    expect(await watermarkCount()).toBe(0)
  })

  it('reports a numeric child and a JSON date of birth before any write', async () => {
    await conn.query('DELETE FROM `child`')
    await conn.query('DELETE FROM `patient`')
    await conn.query('DELETE FROM `document`')
    await conn.query('DELETE FROM `snap`')
    await conn.query('INSERT INTO `document` (`id`, `host_type`) VALUES (1, 1)')
    await conn.query('INSERT INTO `patient` (`id`) VALUES (1)')
    const stored = '{"bag":{"n":"nope"},"born":"0000-00-00"}'
    await conn.query('INSERT INTO `snap` (`id`, `data`) VALUES (1, ?)', [stored])
    const result = await preflight()
    const columns = result.edgeCases ?? []
    expect(
      columns.some((column) => column.column === 'data' && column.action === 'json_key_dropped'),
    ).toBe(true)
    expect(
      columns.some((column) => column.column === 'data' && column.reason_code === 'dob_unreadable'),
    ).toBe(true)
    expect(JSON.stringify(columns)).not.toContain('0000-00-00')
    expect(JSON.stringify(columns)).not.toContain('data.bag')
    const [rows] = await conn.query('SELECT CAST(`data` AS CHAR) AS data FROM `snap`')
    expect((rows as { data: string }[])[0]?.data).toContain('nope')
    expect(await watermarkCount()).toBe(0)
  })
})
