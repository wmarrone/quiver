import { fileURLToPath } from 'node:url'
import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { h } from '../hmac.js'
import { loadMap } from '../map/loadMap.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import { jsonPathRemap } from './jsonPathRemap.js'
import { slugRemap } from './slugRemap.js'

const pepper = 'appendix-test-pepper'
const oldSlug = 'abcdefghijklmnopqrstuvwx'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'quiver_surrogate', identifies: 'none', notes: 'fixture', ...partial }
}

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

const fixtureTables = [
  'CREATE TABLE `marketing_support_list_membership` (`id` INT NOT NULL PRIMARY KEY, `slug` VARCHAR(64) NOT NULL)',
  'CREATE TABLE `location` (`id` INT NOT NULL PRIMARY KEY, `slug` VARCHAR(64) NOT NULL)',
  'CREATE TABLE `vcp_plan_group` (`id` INT NOT NULL PRIMARY KEY, `slug` VARCHAR(64) NOT NULL)',
  'CREATE TABLE `vcp_plan_unit` (`id` INT NOT NULL PRIMARY KEY, `slug` VARCHAR(64) NOT NULL)',
  'CREATE TABLE `marketing_support_list_download_grant` (`id` INT NOT NULL PRIMARY KEY, `member_slugs_json` JSON NULL)',
  'CREATE TABLE `scheduled_work_item` (`id` INT NOT NULL PRIMARY KEY, `payload_json` JSON NULL)',
  'CREATE TABLE `vcp_plan_frozen_month` (`id` INT NOT NULL PRIMARY KEY, `payload` JSON NULL)',
  'CREATE TABLE `vcp_plan_revision` (`id` INT NOT NULL PRIMARY KEY, `working_snapshot` JSON NULL)',
  'CREATE TABLE `_sanitize_idmap` (`table_name` VARCHAR(64) NOT NULL, `old_id` BIGINT NOT NULL, `new_id` BIGINT NOT NULL, PRIMARY KEY (`table_name`, `old_id`))',
]

async function createFixtureTables(conn: Connection): Promise<void> {
  for (const sql of fixtureTables) await conn.query(sql)
}

async function seedFixture(conn: Connection, locationId: number): Promise<void> {
  await conn.query('INSERT INTO `marketing_support_list_membership` (`id`, `slug`) VALUES (1, ?)', [
    oldSlug,
  ])
  await conn.query('INSERT INTO `location` (`id`, `slug`) VALUES (1, ?)', [oldSlug])
  await conn.query('INSERT INTO `vcp_plan_group` (`id`, `slug`) VALUES (1, ?)', [oldSlug])
  await conn.query('INSERT INTO `vcp_plan_unit` (`id`, `slug`) VALUES (1, ?)', [oldSlug])
  const snapshot = {
    groups: [{ slug: oldSlug, parentGroupSlug: oldSlug }],
    units: [
      {
        slug: oldSlug,
        groupSlug: oldSlug,
        locationId,
        operatingUnitId: 20,
        targetOrgId: 30,
        scopeKey: 'org:30:loc:10',
      },
    ],
  }
  await conn.query(
    'INSERT INTO `marketing_support_list_download_grant` (`id`, `member_slugs_json`) VALUES (1, ?)',
    [JSON.stringify([oldSlug])],
  )
  await conn.query('INSERT INTO `scheduled_work_item` (`id`, `payload_json`) VALUES (1, ?)', [
    JSON.stringify({ locationSlugs: [oldSlug] }),
  ])
  await conn.query('INSERT INTO `vcp_plan_frozen_month` (`id`, `payload`) VALUES (1, ?)', [
    JSON.stringify({ groupSlug: oldSlug, parentGroupSlug: oldSlug }),
  ])
  await conn.query('INSERT INTO `vcp_plan_revision` (`id`, `working_snapshot`) VALUES (1, ?)', [
    JSON.stringify(snapshot),
  ])
  await conn.query(
    'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)',
    ['location', 10, 2, 'operating_unit', 20, 4, 'org', 30, 1],
  )
  await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
}

async function fixture(conn: Connection, locationId: number): Promise<void> {
  await createFixtureTables(conn)
  await seedFixture(conn, locationId)
}

describe('json path remap on MySQL', () => {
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

  it('rewrites the 11 paths from the id map and the slug map', async () => {
    const loaded = loadMap(fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)))
    const paths = loaded.map.entries.filter(
      (item) => item.path !== undefined && item.action === 'structural_remap',
    )
    expect(paths).toHaveLength(11)
    expect(paths.find((item) => item.path === 'member_slugs_json[]')?.remap_domain).toBe(
      'marketing_support_list_membership',
    )
    await fixture(conn, 10)
    const slugs = loaded.map.entries.filter(
      (item) =>
        item.remap_format === 'slug' &&
        item.column === 'slug' &&
        [
          'marketing_support_list_membership',
          'location',
          'vcp_plan_group',
          'vcp_plan_unit',
        ].includes(item.table),
    )
    const schema = {
      columns: [],
      indexes: slugs.map((item) => ({
        table: item.table,
        indexName: 'UQ',
        column: item.column ?? 'slug',
        nonUnique: false,
        seq: 1,
      })),
      foreignKeys: [],
      triggers: [],
    }
    await slugRemap(asSql(conn), schema, slugs, pepper, 'run')
    await jsonPathRemap(asSql(conn), paths, pepper, 'run')
    const membership = h(pepper, ['marketing_support_list_membership', 'slug', oldSlug], 24)
    const patient = h(pepper, ['cdr_patient', 'slug', oldSlug], 24)
    expect(membership).not.toBe(patient)
    const [members] = await conn.query(
      'SELECT `member_slugs_json` AS doc FROM `marketing_support_list_download_grant`',
    )
    const memberDoc = (members as Array<{ doc: string[] }>)[0]?.doc
    expect(memberDoc).toEqual([membership])
    const [payload] = await conn.query('SELECT `payload_json` AS doc FROM `scheduled_work_item`')
    const locations = (payload as Array<{ doc: { locationSlugs: string[] } }>)[0]?.doc.locationSlugs
    // QVR-216: payload_json is copied as stored, so its slugs are not remapped.
    expect(locations?.[0]).toBe(oldSlug)
    const [grantText] = await conn.query(
      'SELECT CAST(`member_slugs_json` AS CHAR) AS text FROM `marketing_support_list_download_grant`',
    )
    expect((grantText as Array<{ text: string }>)[0]?.text).not.toContain(oldSlug)
    const [revision] = await conn.query('SELECT `working_snapshot` AS doc FROM `vcp_plan_revision`')
    const unit = (revision as Array<{ doc: { units: Array<Record<string, unknown>> } }>)[0]?.doc
      .units[0]
    expect(unit?.targetOrgId).toBe(1)
    expect(unit?.locationId).toBe(2)
    expect(unit?.operatingUnitId).toBe(4)
    expect(unit?.scopeKey).toBe('org:1:loc:2')
    expect(unit?.slug).not.toBe(oldSlug)
    expect(unit?.groupSlug).not.toBe(oldSlug)
  })

  it('names the table and path when an integer id is dangling', async () => {
    const paths = [
      entry({
        table: 'vcp_plan_revision',
        path: 'working_snapshot.units[].locationId',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'location',
      }),
    ]
    await fixture(conn, 424242)
    let message = ''
    try {
      await jsonPathRemap(asSql(conn), paths, pepper, 'run')
    } catch (error) {
      message = error instanceof Error ? error.message : ''
    }
    expect(message).toMatch(
      /dangling id vcp_plan_revision\.working_snapshot\.units\[\]\.locationId/,
    )
    expect(message).not.toContain('424242')
  })
})
