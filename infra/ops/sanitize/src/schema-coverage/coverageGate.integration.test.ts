import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { coverageGate } from './coverageGate.js'
import { loadLiveSchema, type SqlConn } from './liveSchema.js'

const noSafeColumns = { tables: {} }

const database = 'sanitize_coverage_gate'

async function open(): Promise<Connection> {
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

function asSql(conn: Connection): SqlConn {
  return {
    async query(sql: string, params?: unknown[]) {
      const [rows, fields] = await conn.query(sql, params as never[])
      return [rows, fields]
    },
  }
}

async function reset(conn: Connection): Promise<void> {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  const [rows] = await conn.query('SHOW TABLES')
  for (const row of rows as Array<Record<string, string>>) {
    const name = Object.values(row)[0]
    if (name !== undefined) await conn.query(`DROP TABLE IF EXISTS \`${name}\``)
  }
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

describe('coverage gate on MySQL', () => {
  let conn: Connection

  beforeAll(async () => {
    conn = await open()
  })

  beforeEach(async () => {
    await reset(conn)
  })

  afterAll(async () => {
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await conn.end()
  })

  it('ignores _sanitize_ tables and fails sanitize_x and evil_col', async () => {
    await conn.query(
      'CREATE TABLE `org` (`id` INT NOT NULL PRIMARY KEY, `name` VARCHAR(32) NOT NULL)',
    )
    await conn.query('CREATE TABLE `_sanitize_x` (`id` INT NOT NULL PRIMARY KEY)')
    await conn.query('CREATE TABLE `sanitize_x` (`id` INT NOT NULL PRIMARY KEY)')
    const mapped = [
      entry({ table: 'org', class: 'phi', action: 'keep' }),
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({ table: 'org', column: 'name', action: 'keep' }),
    ]
    const withStranger = await loadLiveSchema(asSql(conn))
    expect(() => coverageGate(withStranger, mapped, [], noSafeColumns)).toThrow(
      /unclassified table sanitize_x/,
    )
    await conn.query('DROP TABLE `sanitize_x`')
    await conn.query('ALTER TABLE `org` ADD COLUMN `evil_col` INT NULL')
    const withEvil = await loadLiveSchema(asSql(conn))
    expect(() => coverageGate(withEvil, mapped, [], noSafeColumns)).toThrow(
      /unmapped column org.evil_col/,
    )
    await conn.query('ALTER TABLE `org` DROP COLUMN `evil_col`')
    const helpersOnly = await loadLiveSchema(asSql(conn))
    expect(() => coverageGate(helpersOnly, mapped, [], noSafeColumns)).not.toThrow()
  })

  it('fails a scrub_fake unique index shorter than 16', async () => {
    await conn.query(
      'CREATE TABLE `person` (`id` INT NOT NULL PRIMARY KEY, `email` VARCHAR(12) NOT NULL, UNIQUE KEY `UQ_email` (`email`))',
    )
    const live = await loadLiveSchema(asSql(conn))
    expect(() =>
      coverageGate(
        live,
        [
          entry({ table: 'person', class: 'phi', action: 'keep' }),
          entry({
            table: 'person',
            column: 'id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
          }),
          entry({ table: 'person', column: 'email', action: 'scrub_fake', fake_format: 'opaque' }),
        ],
        [],
        noSafeColumns,
      ),
    ).toThrow(/scrub_fake unique index shorter than 16 person.email/)
  })
})
