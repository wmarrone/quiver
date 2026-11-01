import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import { applyPolymorphic } from './polymorphic.js'

const pepper = 'appendix-test-pepper'

async function open(): Promise<Connection> {
  const database = process.env.DB_NAME ?? 'quiver_sanitize'
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\``)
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

describe('polymorphic remap on MySQL', () => {
  let conn: Connection

  beforeAll(async () => {
    conn = await open()
  })

  beforeEach(async () => {
    await reset(conn)
  })

  afterAll(async () => {
    await conn.end()
  })

  it('maps host ids through host_type and unlisted resource ids through audit_unlisted', async () => {
    await conn.query(
      'CREATE TABLE `document` (`id` INT NOT NULL PRIMARY KEY, `host_type` INT NOT NULL, `host_id` INT NULL)',
    )
    await conn.query(
      'CREATE TABLE `external_credential` (`id` INT NOT NULL PRIMARY KEY, `host_type` INT NOT NULL, `host_id` INT NULL)',
    )
    await conn.query(
      'CREATE TABLE `audit_log` (`id` INT NOT NULL PRIMARY KEY, `action` VARCHAR(64) NOT NULL, `resource_type` VARCHAR(64) NOT NULL, `resource_id` BIGINT NULL)',
    )
    await conn.query('INSERT INTO `document` (`id`, `host_type`, `host_id`) VALUES (1, 1, 10)')
    await conn.query(
      'INSERT INTO `external_credential` (`id`, `host_type`, `host_id`) VALUES (1, 6, 7)',
    )
    await conn.query(
      'INSERT INTO `audit_log` (`id`, `action`, `resource_type`, `resource_id`) VALUES (1, ?, ?, 10), (2, ?, ?, 42)',
      ['org.read', 'org', 'made_up.event', 'made_up_type'],
    )
    await conn.query(
      `CREATE TABLE \`_sanitize_idmap\` (
        \`table_name\` VARCHAR(64) NOT NULL, \`old_id\` BIGINT NOT NULL, \`new_id\` BIGINT NOT NULL,
        PRIMARY KEY (\`table_name\`, \`old_id\`))`,
    )
    await conn.query(
      'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES (?, ?, ?), (?, ?, ?)',
      ['org', 10, 2, 'vendor', 7, 6],
    )
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    await applyPolymorphic(
      asSql(conn),
      [
        entry({
          table: 'document',
          column: 'host_id',
          action: 'structural_remap',
          remap_format: 'host_id',
          remap_domain: 'document_host',
        }),
        entry({
          table: 'external_credential',
          column: 'host_id',
          action: 'structural_remap',
          remap_format: 'host_id',
          remap_domain: 'external_credential_host',
        }),
        entry({
          table: 'audit_log',
          column: 'resource_id',
          action: 'structural_remap',
          remap_format: 'resource_id',
        }),
      ],
      pepper,
      'run',
    )
    const [docs] = await conn.query('SELECT `host_id` AS host_id FROM `document`')
    expect((docs as Array<{ host_id: number }>)[0]?.host_id).toBe(2)
    const [creds] = await conn.query('SELECT `host_id` AS host_id FROM `external_credential`')
    expect((creds as Array<{ host_id: number }>)[0]?.host_id).toBe(6)
    const [audit] = await conn.query(
      'SELECT `resource_id` AS resource_id FROM `audit_log` ORDER BY `id`',
    )
    const ids = (audit as Array<{ resource_id: number | string }>).map((row) =>
      String(row.resource_id),
    )
    expect(ids[0]).toBe('2')
    expect(ids[1]).toBe('1')
    expect(ids).not.toContain('42')
    const [left] = await conn.query(
      'SELECT COUNT(*) AS c FROM `audit_log` WHERE `resource_id` = 42',
    )
    expect(Number((left as Array<{ c: number }>)[0]?.c)).toBe(0)
  })

  it('aborts a host_type code outside the codebook', async () => {
    await conn.query(
      'CREATE TABLE `document` (`id` INT NOT NULL PRIMARY KEY, `host_type` INT NOT NULL, `host_id` INT NULL)',
    )
    await conn.query('INSERT INTO `document` (`id`, `host_type`, `host_id`) VALUES (1, 99, 10)')
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    await expect(
      applyPolymorphic(
        asSql(conn),
        [
          entry({
            table: 'document',
            column: 'host_id',
            action: 'structural_remap',
            remap_format: 'host_id',
            remap_domain: 'document_host',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/unknown host_type 99 on document_host/)
  })
})
