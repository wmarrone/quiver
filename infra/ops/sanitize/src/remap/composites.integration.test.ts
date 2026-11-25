import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import { applyComposites, remapRunId, remapScopeKey, remapTriggerKey } from './composites.js'
import { jsonPathRemap } from './jsonPathRemap.js'

const pepper = 'appendix-test-pepper'
const slug = 'abcdefghijklmnopqrstuvwx'
const idem = `noah-es-${slug}-tenant-1-0123456789ab`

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

async function maps(conn: Connection): Promise<void> {
  await conn.query(
    `CREATE TABLE \`_sanitize_idmap\` (
      \`table_name\` VARCHAR(64) NOT NULL, \`old_id\` BIGINT NOT NULL, \`new_id\` BIGINT NOT NULL,
      PRIMARY KEY (\`table_name\`, \`old_id\`))`,
  )
  await conn.query(
    `CREATE TABLE \`_sanitize_slugmap\` (
      \`domain\` VARCHAR(64) NOT NULL, \`old_slug\` CHAR(24) NOT NULL, \`new_slug\` CHAR(24) NOT NULL,
      PRIMARY KEY (\`domain\`, \`old_slug\`))`,
  )
  const pairs = [
    ['org', 10, 2],
    ['location', 20, 3],
    ['operating_unit', 30, 1],
    ['cdr_visit', 7, 4],
    ['cdr_patient_device', 8, 5],
    ['cdr_ingestion_run', 15, 9],
  ]
  for (const [table, oldId, newId] of pairs) {
    await conn.query(
      'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES (?, ?, ?)',
      [table, oldId, newId],
    )
  }
  await conn.query(
    'INSERT INTO `_sanitize_slugmap` (`domain`, `old_slug`, `new_slug`) VALUES (?, ?, ?)',
    ['noah_es_connection', slug, '95c405b0967757595f051ee3'],
  )
  await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
}

describe('composite remap on MySQL', () => {
  let conn: Connection

  beforeAll(async () => {
    conn = await open()
  })

  beforeEach(async () => {
    await reset(conn)
    await maps(conn)
  })

  afterAll(async () => {
    await conn.end()
  })

  it('rewrites scope, trigger, idempotency, and run id, and matches JSON scopeKey', async () => {
    await conn.query(
      `CREATE TABLE \`vcp_plan_unit\` (
        \`id\` INT NOT NULL PRIMARY KEY,
        \`scope_key\` VARCHAR(64) NULL
      )`,
    )
    await conn.query(
      `CREATE TABLE \`marketing_support_list\` (
        \`id\` INT NOT NULL PRIMARY KEY,
        \`trigger_key\` VARCHAR(64) NULL
      )`,
    )
    await conn.query(
      `CREATE TABLE \`noah_es_event\` (
        \`id\` INT NOT NULL PRIMARY KEY,
        \`idempotency_key\` VARCHAR(128) NULL,
        \`run_id\` VARCHAR(32) NULL
      )`,
    )
    await conn.query(
      'CREATE TABLE `vcp_plan_revision` (`id` INT NOT NULL PRIMARY KEY, `working_snapshot` JSON NULL)',
    )
    await conn.query(
      'INSERT INTO `vcp_plan_unit` (`id`, `scope_key`) VALUES (1, ?), (2, ?), (3, ?)',
      ['org:10', 'org:10:loc:20', 'org:10:ou:30'],
    )
    await conn.query(
      'INSERT INTO `marketing_support_list` (`id`, `trigger_key`) VALUES (1, ?), (2, ?)',
      ['visit:7', 'device:8'],
    )
    await conn.query(
      'INSERT INTO `noah_es_event` (`id`, `idempotency_key`, `run_id`) VALUES (1, ?, ?), (2, ?, ?)',
      [idem, '15', 'not-a-key', '15'],
    )
    await conn.query('INSERT INTO `vcp_plan_revision` (`id`, `working_snapshot`) VALUES (1, ?)', [
      JSON.stringify({ units: [{ scopeKey: 'org:10:loc:20' }] }),
    ])
    const columns = [
      entry({
        table: 'vcp_plan_unit',
        column: 'scope_key',
        action: 'structural_remap',
        remap_format: 'scope_key',
      }),
      entry({
        table: 'marketing_support_list',
        column: 'trigger_key',
        action: 'structural_remap',
        remap_format: 'trigger_key',
      }),
      entry({
        table: 'noah_es_event',
        column: 'idempotency_key',
        action: 'structural_remap',
        remap_format: 'idempotency_key',
      }),
      entry({
        table: 'noah_es_event',
        column: 'run_id',
        action: 'structural_remap',
        remap_format: 'run_id',
      }),
    ]
    await applyComposites(asSql(conn), columns, pepper, 'run')
    await jsonPathRemap(
      asSql(conn),
      [
        entry({
          table: 'vcp_plan_revision',
          path: 'working_snapshot.units[].scopeKey',
          action: 'structural_remap',
          remap_format: 'scope_key',
        }),
      ],
      pepper,
      'run',
    )
    const [scopes] = await conn.query(
      'SELECT `scope_key` AS scope_key FROM `vcp_plan_unit` ORDER BY `id`',
    )
    expect((scopes as Array<{ scope_key: string }>).map((row) => row.scope_key)).toEqual([
      'org:2',
      'org:2:loc:3',
      'org:2:ou:1',
    ])
    const [triggers] = await conn.query(
      'SELECT `trigger_key` AS trigger_key FROM `marketing_support_list` ORDER BY `id`',
    )
    expect((triggers as Array<{ trigger_key: string }>).map((row) => row.trigger_key)).toEqual([
      'visit:4',
      'device:5',
    ])
    const [events] = await conn.query(
      'SELECT `idempotency_key` AS idempotency_key, `run_id` AS run_id FROM `noah_es_event` ORDER BY `id`',
    )
    const eventRows = events as Array<{ idempotency_key: string | null; run_id: string }>
    expect(eventRows[0]?.idempotency_key).toBe(
      `noah-es-95c405b0967757595f051ee3-tenant-1-0123456789ab`,
    )
    expect(eventRows[0]?.run_id).toBe('9')
    expect(eventRows[1]?.idempotency_key).toBeNull()
    const [revision] = await conn.query('SELECT `working_snapshot` AS doc FROM `vcp_plan_revision`')
    const scopeKey = (revision as Array<{ doc: { units: Array<{ scopeKey: string }> } }>)[0]?.doc
      .units[0]?.scopeKey
    expect(scopeKey).toBe(
      remapScopeKey(
        'org:10:loc:20',
        (domain, id) => {
          const table: Record<string, string> = { org: '2', location: '3' }
          return domain === 'org' && id === '10'
            ? table.org
            : domain === 'location' && id === '20'
              ? table.location
              : undefined
        },
        'json',
      ),
    )
    expect(scopeKey).toBe('org:2:loc:3')
  })

  it('aborts a scope or trigger or run id that does not match', async () => {
    await conn.query(
      'CREATE TABLE `vcp_plan_unit` (`id` INT NOT NULL PRIMARY KEY, `scope_key` VARCHAR(64) NULL)',
    )
    await conn.query('INSERT INTO `vcp_plan_unit` (`id`, `scope_key`) VALUES (1, ?)', [
      'org:10:zone:3',
    ])
    await expect(
      applyComposites(
        asSql(conn),
        [
          entry({
            table: 'vcp_plan_unit',
            column: 'scope_key',
            action: 'structural_remap',
            remap_format: 'scope_key',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/scope_key mismatch/)
    await conn.query(
      'CREATE TABLE `marketing_support_list` (`id` INT NOT NULL PRIMARY KEY, `trigger_key` VARCHAR(64) NULL)',
    )
    await conn.query('INSERT INTO `marketing_support_list` (`id`, `trigger_key`) VALUES (1, ?)', [
      'person:1',
    ])
    await expect(
      applyComposites(
        asSql(conn),
        [
          entry({
            table: 'marketing_support_list',
            column: 'trigger_key',
            action: 'structural_remap',
            remap_format: 'trigger_key',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/trigger_key mismatch/)
    await conn.query(
      'CREATE TABLE `noah_es_event` (`id` INT NOT NULL PRIMARY KEY, `run_id` VARCHAR(32) NULL)',
    )
    await conn.query('INSERT INTO `noah_es_event` (`id`, `run_id`) VALUES (1, ?)', ['run-15'])
    await expect(
      applyComposites(
        asSql(conn),
        [
          entry({
            table: 'noah_es_event',
            column: 'run_id',
            action: 'structural_remap',
            remap_format: 'run_id',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/run_id is not a decimal id/)
  })

  it('deletes a membership whose visit id is gone and keeps the mapped key', async () => {
    await conn.query(
      'CREATE TABLE `marketing_support_list_membership` (`id` INT NOT NULL PRIMARY KEY, `trigger_key` VARCHAR(40) NOT NULL)',
    )
    await conn.query(
      'INSERT INTO `marketing_support_list_membership` (`id`, `trigger_key`) VALUES (1, ?), (2, ?)',
      ['visit:7', 'visit:99'],
    )
    await applyComposites(
      asSql(conn),
      [
        entry({
          table: 'marketing_support_list_membership',
          column: 'trigger_key',
          action: 'structural_remap',
          remap_format: 'trigger_key',
          orphan_policy: 'delete_row',
        }),
      ],
      pepper,
      'run',
    )
    const [rows] = await conn.query(
      'SELECT `id` AS id, `trigger_key` AS trigger_key FROM `marketing_support_list_membership`',
    )
    expect(rows).toEqual([{ id: 1, trigger_key: 'visit:4' }])
  })

  /** What the TypeScript function does with one stored key: the new text, or the error it throws. */
  function oracle(
    fn: (value: string, lookup: (domain: string, id: string) => string | undefined) => unknown,
    value: string,
  ): string {
    const table: Record<string, string> = {
      'org:10': '2',
      'location:20': '3',
      'operating_unit:30': '1',
      'cdr_visit:7': '4',
      'cdr_patient_device:8': '5',
      'cdr_ingestion_run:15': '9',
    }
    try {
      return String(fn(value, (domain, id) => table[`${domain}:${id}`]))
    } catch (error) {
      return `error: ${(error as Error).message.split(' ').slice(0, 2).join(' ')}`
    }
  }

  async function runOne(
    table: string,
    column: string,
    format: MapEntry['remap_format'],
    value: string,
    width: number,
  ): Promise<string> {
    await conn.query(`DROP TABLE IF EXISTS \`${table}\``)
    await conn.query(
      `CREATE TABLE \`${table}\` (\`id\` INT NOT NULL PRIMARY KEY, \`${column}\` VARCHAR(${width}) NOT NULL)`,
    )
    await conn.query(`INSERT INTO \`${table}\` (\`id\`, \`${column}\`) VALUES (1, ?)`, [value])
    try {
      await applyComposites(
        asSql(conn),
        [entry({ table, column, action: 'structural_remap', remap_format: format })],
        pepper,
        'run',
      )
    } catch (error) {
      return `error: ${(error as Error).message.split(' ').slice(0, 2).join(' ')}`
    }
    const [rows] = await conn.query(`SELECT \`${column}\` AS v FROM \`${table}\``)
    return String((rows as Array<{ v: string }>)[0]?.v)
  }

  it('gives a scope key the answer the TypeScript function gives, edge cases included', async () => {
    const values = [
      'org:10',
      'org:10:loc:20',
      'org:10:ou:30',
      'org:10:unattributed',
      'org:010',
      'org:11',
      'org:10 ',
      'org:10\n',
      ' org:10',
      'ORG:10',
      'org:10:loc:21',
      'org:10:zone:3',
      'org:',
    ]
    for (const value of values) {
      const got = await runOne('vcp_plan_unit', 'scope_key', 'scope_key', value, 64)
      expect(got, JSON.stringify(value)).toBe(oracle((v, l) => remapScopeKey(v, l, 'x'), value))
    }
  })

  it('gives a run id the answer the TypeScript function gives, edge cases included', async () => {
    for (const value of ['15', '015', '16', '15 ', '15\n', '', 'x', '9999999999999999999999']) {
      const got = await runOne('noah_es_event', 'run_id', 'run_id', value, 32)
      expect(got, JSON.stringify(value)).toBe(oracle((v, l) => remapRunId(v, l, 'x'), value))
    }
  })

  it('gives a trigger key the answer the TypeScript function gives, edge cases included', async () => {
    const values = [
      'visit:7',
      'device:8',
      'visit:07',
      'visit:8',
      'device:7',
      'visit:7\n',
      'visit:7 ',
      'VISIT:7',
      'visit:',
      'person:1',
      'visit:99999999999999999999999',
    ]
    for (const value of values) {
      // A key the map lacks is the orphan policy's to clear or delete. With none, the run stops.
      const expected = oracle((v, l) => {
        const next = remapTriggerKey(v, l, 'x')
        if (next === null) throw new Error('orphan foreign key')
        return next
      }, value)
      const got = await runOne('marketing_support_list', 'trigger_key', 'trigger_key', value, 64)
      expect(got.split(' ').slice(0, 2).join(' '), JSON.stringify(value)).toBe(
        expected.split(' ').slice(0, 2).join(' '),
      )
      if (!expected.startsWith('error')) expect(got, JSON.stringify(value)).toBe(expected)
    }
  })
})
