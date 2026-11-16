import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { loadLiveSchema, type SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import { applyRemap } from './applyRemap.js'
import { assignSurrogates } from './assignSurrogates.js'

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
  return {
    semantic_role: 'quiver_surrogate',
    identifies: 'organization',
    notes: 'fixture',
    ...partial,
  }
}

const entries: MapEntry[] = [
  entry({ table: 'org', column: 'id', action: 'structural_remap', remap_format: 'surrogate_int' }),
  entry({ table: 'wide', column: 'id', action: 'structural_remap', remap_format: 'surrogate_int' }),
  entry({
    table: 'child',
    column: 'org_id',
    action: 'structural_remap',
    remap_format: 'surrogate_int',
    remap_domain: 'org',
  }),
  entry({
    table: 'cdr_org_ingest_lease',
    column: 'org_id',
    action: 'structural_remap',
    remap_format: 'surrogate_int',
    remap_domain: 'org',
  }),
]

async function seed(conn: Connection): Promise<void> {
  await conn.query('CREATE TABLE `org` (`id` INT NOT NULL PRIMARY KEY AUTO_INCREMENT)')
  await conn.query('CREATE TABLE `wide` (`id` INT NOT NULL PRIMARY KEY AUTO_INCREMENT)')
  await conn.query('CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `org_id` INT NULL)')
  await conn.query('CREATE TABLE `cdr_org_ingest_lease` (`org_id` INT NOT NULL PRIMARY KEY)')
  await conn.query('INSERT INTO `org` (`id`) VALUES (10), (20), (30)')
  await conn.query('INSERT INTO `wide` (`id`) VALUES (1), (2), (100)')
  await conn.query('INSERT INTO `child` (`id`, `org_id`) VALUES (1, 10)')
  await conn.query('INSERT INTO `cdr_org_ingest_lease` (`org_id`) VALUES (10), (20), (30)')
  await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
}

async function orgMap(conn: Connection): Promise<Record<string, string>> {
  const [rows] = await conn.query(
    'SELECT `old_id` AS old_id, `new_id` AS new_id FROM `_sanitize_idmap` WHERE `table_name` = ? ORDER BY `old_id`',
    ['org'],
  )
  const mapped: Record<string, string> = {}
  for (const row of rows as Array<{ old_id: number | string; new_id: number | string }>) {
    mapped[String(row.old_id)] = String(row.new_id)
  }
  return mapped
}

async function autoIncrement(conn: Connection, table: string): Promise<number | null> {
  await conn.query('SET SESSION information_schema_stats_expiry = 0')
  const [rows] = await conn.query(
    `SELECT AUTO_INCREMENT AS auto_increment FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table],
  )
  const value = (rows as Array<{ auto_increment: number | string | null }>)[0]?.auto_increment
  return value === null || value === undefined ? null : Number(value)
}

describe('surrogate remap on MySQL', () => {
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

  async function remap(pepperText: string): Promise<string[]> {
    await seed(conn)
    const sql: string[] = []
    const recorded: SqlConn = {
      async query(text: string, params?: unknown[]) {
        sql.push(text)
        return asSql(conn).query(text, params)
      },
    }
    const schema = await loadLiveSchema(recorded)
    await assignSurrogates(recorded, schema, entries, pepperText, 'run')
    await applyRemap(recorded, schema, entries, 'run')
    return sql
  }

  it('permutes org ids 10, 20, 30 to 2, 3, 1 and leaves the lease key as a reference', async () => {
    const sql = await remap(pepper)
    const mapped = await orgMap(conn)
    expect(mapped).toEqual({ '10': '2', '20': '3', '30': '1' })
    const deltas = [10, 20, 30].map((id) => Number(mapped[String(id)]) - id)
    expect(new Set(deltas).size).toBe(3)
    expect(await autoIncrement(conn, 'org')).toBe(4)
    expect(await autoIncrement(conn, 'wide')).toBe(4)
    expect(await autoIncrement(conn, 'cdr_org_ingest_lease')).toBeNull()
    expect(sql.some((text) => text.includes('ALTER TABLE `cdr_org_ingest_lease`'))).toBe(false)
    const [lease] = await conn.query(
      'SELECT `org_id` AS org_id FROM `cdr_org_ingest_lease` ORDER BY `org_id`',
    )
    expect((lease as Array<{ org_id: number }>).map((row) => row.org_id)).toEqual([1, 2, 3])
    const [child] = await conn.query('SELECT `org_id` AS org_id FROM `child`')
    expect((child as Array<{ org_id: number }>)[0]?.org_id).toBe(2)
    const [wide] = await conn.query('SELECT MAX(`id`) AS max_id FROM `wide`')
    expect(Number((wide as Array<{ max_id: number }>)[0]?.max_id) + 1).toBe(4)
  })

  it('repeats the same map for the same pepper and a different map for another pepper', async () => {
    await remap(pepper)
    const first = await orgMap(conn)
    await reset(conn)
    await remap(pepper)
    expect(await orgMap(conn)).toEqual(first)
    await reset(conn)
    await remap('other-pepper')
    expect(await orgMap(conn)).not.toEqual(first)
  })

  it('throws before writing when the offset overflows int', async () => {
    await conn.query('CREATE TABLE `wide` (`id` INT NOT NULL PRIMARY KEY AUTO_INCREMENT)')
    await conn.query('INSERT INTO `wide` (`id`) VALUES (2000000000)')
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const sql: string[] = []
    const recorded: SqlConn = {
      async query(text: string, params?: unknown[]) {
        sql.push(text)
        return asSql(conn).query(text, params)
      },
    }
    const schema = await loadLiveSchema(recorded)
    const onlyWide = [
      entry({
        table: 'wide',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ]
    await expect(assignSurrogates(recorded, schema, onlyWide, pepper, 'run')).rejects.toThrow(
      /surrogate offset overflows wide/,
    )
    expect(sql.some((text) => text.startsWith('UPDATE'))).toBe(false)
    const [rows] = await conn.query('SELECT `id` AS id FROM `wide`')
    expect((rows as Array<{ id: number }>)[0]?.id).toBe(2000000000)
  })

  it('remaps a column that sits in a unique key', async () => {
    await conn.query('CREATE TABLE `org` (`id` INT NOT NULL PRIMARY KEY AUTO_INCREMENT)')
    await conn.query(
      'CREATE TABLE `ranked` (`id` INT NOT NULL PRIMARY KEY, `label` VARCHAR(8) NOT NULL, `org_id` INT NOT NULL, UNIQUE KEY `UQ_ranked_org` (`org_id`))',
    )
    await conn.query('INSERT INTO `org` (`id`) VALUES (1), (2), (3)')
    await conn.query(
      "INSERT INTO `ranked` (`id`, `label`, `org_id`) VALUES (1, 'a', 1), (2, 'b', 2), (3, 'c', 3)",
    )
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const swapping = [
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'ranked',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await assignSurrogates(asSql(conn), schema, swapping, pepper, 'run')
    await applyRemap(asSql(conn), schema, swapping, 'run')
    const [rows] = await conn.query(
      'SELECT `label` AS label, `org_id` AS org_id FROM `ranked` ORDER BY `label`',
    )
    expect(rows).toEqual([
      { label: 'a', org_id: 2 },
      { label: 'b', org_id: 3 },
      { label: 'c', org_id: 1 },
    ])
  })

  it('clears a child id that is not in the org map and deletes a required orphan', async () => {
    await seed(conn)
    await conn.query('INSERT INTO `child` (`id`, `org_id`) VALUES (2, 99)')
    await conn.query('CREATE TABLE `note` (`id` INT NOT NULL PRIMARY KEY, `org_id` INT NOT NULL)')
    await conn.query('INSERT INTO `note` (`id`, `org_id`) VALUES (1, 10), (2, 99)')
    const child = entry({
      ...entries[2],
      orphan_policy: 'clear',
    })
    const note = entry({
      table: 'note',
      column: 'org_id',
      action: 'structural_remap',
      remap_format: 'surrogate_int',
      remap_domain: 'org',
      orphan_policy: 'delete_row',
    })
    const schema = await loadLiveSchema(asSql(conn))
    const mapped = [entries[0], entries[1], child, entries[3], note]
    await assignSurrogates(asSql(conn), schema, mapped, pepper, 'run')
    const orgIds = await orgMap(conn)
    await applyRemap(asSql(conn), schema, mapped, 'run')
    const [childRows] = await conn.query(
      'SELECT `id` AS id, `org_id` AS org_id FROM `child` ORDER BY `id`',
    )
    const [noteRows] = await conn.query(
      'SELECT `id` AS id, `org_id` AS org_id FROM `note` ORDER BY `id`',
    )
    const [nullability] = await conn.query(
      `SELECT IS_NULLABLE AS nullable FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'note' AND COLUMN_NAME = 'org_id'`,
    )
    expect(childRows).toEqual([
      { id: 1, org_id: Number(orgIds['10']) },
      { id: 2, org_id: null },
    ])
    expect(noteRows).toEqual([{ id: 1, org_id: Number(orgIds['10']) }])
    expect(nullability).toEqual([{ nullable: 'NO' }])
  })

  it('clears an orphan whose old id is at most the parent count and does not relink it', async () => {
    await conn.query('CREATE TABLE `org` (`id` INT NOT NULL PRIMARY KEY)')
    await conn.query('CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `org_id` INT NULL)')
    await conn.query('INSERT INTO `org` (`id`) VALUES (3), (7), (12)')
    await conn.query('INSERT INTO `child` (`id`, `org_id`) VALUES (1, 3), (2, 2), (3, 5), (4, 99)')
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const mapped = [
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
        orphan_policy: 'clear',
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await assignSurrogates(asSql(conn), schema, mapped, pepper, 'run')
    const orgIds = await orgMap(conn)
    await applyRemap(asSql(conn), schema, mapped, 'run')
    const [rows] = await conn.query(
      'SELECT `id` AS id, `org_id` AS org_id FROM `child` ORDER BY `id`',
    )
    const survivor = Number(orgIds['3'])
    expect(rows).toEqual([
      { id: 1, org_id: survivor },
      { id: 2, org_id: null },
      { id: 3, org_id: null },
      { id: 4, org_id: null },
    ])
    expect(new Set(Object.values(orgIds).map(Number))).toEqual(new Set([1, 2, 3]))
  })

  it('aborts an unlisted orphan on either source and leaves the value', async () => {
    await conn.query('CREATE TABLE `org` (`id` INT NOT NULL PRIMARY KEY)')
    await conn.query('CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `org_id` INT NULL)')
    await conn.query('INSERT INTO `org` (`id`) VALUES (10)')
    await conn.query('INSERT INTO `child` (`id`, `org_id`) VALUES (1, 99)')
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const mapped = [
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await assignSurrogates(asSql(conn), schema, mapped, pepper, 'run')
    await expect(applyRemap(asSql(conn), schema, mapped, 'run', 'prod-clone')).rejects.toThrow(
      /orphan foreign key child.org_id count=1/,
    )
    const [prod] = await conn.query('SELECT `org_id` AS org_id FROM `child`')
    expect(prod).toEqual([{ org_id: 99 }])
    await expect(applyRemap(asSql(conn), schema, mapped, 'run', 'local')).rejects.toThrow(
      /orphan foreign key child.org_id count=1/,
    )
    const [local] = await conn.query('SELECT `org_id` AS org_id FROM `child`')
    expect(local).toEqual([{ org_id: 99 }])
  })

  it('clears a local-only orphan and aborts that same column on a prod clone', async () => {
    await conn.query('CREATE TABLE `org` (`id` INT NOT NULL PRIMARY KEY)')
    await conn.query(
      'CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `org_id` INT NULL, FOREIGN KEY (`org_id`) REFERENCES `org` (`id`))',
    )
    await conn.query('INSERT INTO `org` (`id`) VALUES (10)')
    await conn.query('SET FOREIGN_KEY_CHECKS = 0')
    await conn.query('INSERT INTO `child` (`id`, `org_id`) VALUES (1, 99)')
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const mapped = [
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
        orphan_policy: 'clear',
        sources: ['local'],
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await assignSurrogates(asSql(conn), schema, mapped, pepper, 'run')
    await expect(applyRemap(asSql(conn), schema, mapped, 'run', 'prod-clone')).rejects.toThrow(
      /orphan foreign key child.org_id count=1/,
    )
    await applyRemap(asSql(conn), schema, mapped, 'run', 'local')
    const [rows] = await conn.query('SELECT `org_id` AS org_id FROM `child`')
    expect(rows).toEqual([{ org_id: null }])
  })

  it('aborts when the parent was not permuted and leaves the child value', async () => {
    await conn.query('CREATE TABLE `vendor` (`id` INT NOT NULL PRIMARY KEY)')
    await conn.query('CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `org_id` INT NULL)')
    await conn.query('INSERT INTO `vendor` (`id`) VALUES (4)')
    await conn.query('INSERT INTO `child` (`id`, `org_id`) VALUES (1, 4)')
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const mapped = [
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'vendor',
        orphan_policy: 'clear',
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await assignSurrogates(asSql(conn), schema, mapped, pepper, 'run')
    await expect(applyRemap(asSql(conn), schema, mapped, 'run')).rejects.toThrow(
      /empty id map child.org_id/,
    )
    const [rows] = await conn.query('SELECT `org_id` AS org_id FROM `child`')
    expect(rows).toEqual([{ org_id: 4 }])
  })

  it('deletes an orphan that is part of a composite primary key', async () => {
    await conn.query('CREATE TABLE `location` (`id` INT NOT NULL PRIMARY KEY)')
    await conn.query(
      'CREATE TABLE `equipment_location` (`equipment_id` INT NOT NULL, `location_id` INT NOT NULL, PRIMARY KEY (`equipment_id`, `location_id`))',
    )
    await conn.query('INSERT INTO `location` (`id`) VALUES (10)')
    await conn.query(
      'INSERT INTO `equipment_location` (`equipment_id`, `location_id`) VALUES (1, 10), (2, 99)',
    )
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const mapped = [
      entry({
        table: 'location',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'equipment_location',
        column: 'location_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'location',
        orphan_policy: 'delete_row',
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await assignSurrogates(asSql(conn), schema, mapped, pepper, 'run')
    const [mappedIds] = await conn.query(
      'SELECT `new_id` AS new_id FROM `_sanitize_idmap` WHERE `table_name` = ? AND `old_id` = 10',
      ['location'],
    )
    await applyRemap(asSql(conn), schema, mapped, 'run')
    const [rows] = await conn.query(
      'SELECT `equipment_id` AS equipment_id, `location_id` AS location_id FROM `equipment_location`',
    )
    const next = Number((mappedIds as Array<{ new_id: number }>)[0]?.new_id)
    expect(rows).toEqual([{ equipment_id: 1, location_id: next }])
  })
})
