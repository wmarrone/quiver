import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import type { OrphanTally } from './orphanPolicy.js'
import { applyPolymorphic } from './polymorphic.js'

// The audit and host remaps are SQL now, so each rule is checked against a real MySQL. Every case
// here is a case the row-by-row code had a test for, with the same expected rows.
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

const audit = entry({
  table: 'audit_log',
  column: 'resource_id',
  action: 'structural_remap',
  remap_format: 'resource_id',
  orphan_policy: 'clear',
})

const host = (policy?: MapEntry['orphan_policy']): MapEntry =>
  entry({
    table: 'document',
    column: 'host_id',
    action: 'structural_remap',
    remap_format: 'host_id',
    remap_domain: 'document_host',
    ...(policy === undefined ? {} : { orphan_policy: policy }),
  })

function lookup(
  type: string,
  table: string,
  extra: Partial<AuditResourceRule> = {},
): AuditResourceRule {
  return { action: 'lookup', notes: type, resource_type: type, lookup: table, ...extra }
}

function schemaOf(
  columns: Array<{ table: string; column: string; nullable: boolean; key?: string }>,
): LiveSchema {
  return {
    columns: columns.map((column) => ({
      table: column.table,
      column: column.column,
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: '',
      nullable: column.nullable,
      columnKey: column.key ?? '',
    })),
    indexes: [],
    foreignKeys: [],
    triggers: [],
  }
}

interface AuditRow {
  action?: string
  type: string
  id: number | null
}

describe('audit and host remaps on MySQL', () => {
  let conn: Connection

  beforeAll(async () => {
    conn = await open()
  })

  beforeEach(async () => {
    await reset(conn)
    await conn.query(
      'CREATE TABLE `_sanitize_idmap` (`table_name` VARCHAR(64) NOT NULL, `old_id` BIGINT NOT NULL, `new_id` BIGINT NOT NULL, PRIMARY KEY (`table_name`, `old_id`))',
    )
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
  })

  afterAll(async () => {
    await conn.end()
  })

  async function maps(table: Record<string, Array<[number, number]>>): Promise<void> {
    for (const [name, pairs] of Object.entries(table)) {
      for (const [oldId, newId] of pairs) {
        await conn.query(
          'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES (?, ?, ?)',
          [name, oldId, newId],
        )
      }
    }
  }

  async function auditLog(rows: AuditRow[]): Promise<void> {
    await conn.query(
      'CREATE TABLE `audit_log` (`id` BIGINT NOT NULL PRIMARY KEY, `action` VARCHAR(50) NOT NULL, `resource_type` VARCHAR(50) NOT NULL, `resource_id` INT NULL)',
    )
    for (const [index, row] of rows.entries()) {
      await conn.query(
        'INSERT INTO `audit_log` (`id`, `action`, `resource_type`, `resource_id`) VALUES (?, ?, ?, ?)',
        [index + 1, row.action ?? `${row.type}.read`, row.type, row.id],
      )
    }
  }

  async function resourceIds(): Promise<Array<number | null>> {
    const [rows] = await conn.query('SELECT `resource_id` AS v FROM `audit_log` ORDER BY `id`')
    return (rows as Array<{ v: number | null }>).map((row) => row.v)
  }

  async function run(
    entries: MapEntry[],
    options: {
      source?: 'local' | 'prod-clone'
      schema?: LiveSchema
      rules?: readonly AuditResourceRule[]
    } = {},
  ): Promise<OrphanTally[]> {
    return applyPolymorphic(
      asSql(conn),
      entries,
      pepper,
      'run',
      options.source ?? 'local',
      options.schema,
      options.rules ?? [],
    )
  }

  it('keeps a logged zero and still nulls zero on a deleted table', async () => {
    const rules = [{ action: 'keep' as const, notes: 'zero', when_value: 'zero' as const }]
    const extra = [
      entry({ table: 'assistant_oauth_grant', action: 'delete_rows', class: 'delete_rows' }),
    ]
    for (const source of ['local', 'prod-clone'] as const) {
      await conn.query('DROP TABLE IF EXISTS `audit_log`')
      await conn.query('DELETE FROM `_sanitize_idmap`')
      await maps({ cdr_patient: [[5, 50]] })
      await auditLog([
        { type: 'cdr_patient', id: 0 },
        { type: 'cdr_patient', id: 5 },
        { type: 'assistant_oauth_grant', id: 0 },
      ])
      const tallies = await run([...extra, audit], { source, rules })
      expect(await resourceIds()).toEqual([0, 50, null])
      expect(tallies).toEqual([
        { table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 },
      ])
    }
  })

  it('rewrites a straight lookup through the named table', async () => {
    const straight = [
      ['authorization', 'user', 51],
      ['financial_dashboard_worklist', 'org', 52],
      ['financial_dashboard_ledger', 'org', 52],
      ['financial_dashboard_opportunity_visits', 'org', 52],
      ['cdr_scheduled_harvest', 'org', 52],
      ['marketing_support_list_download', 'marketing_support_list_download_grant', 53],
    ] as const
    const table: Record<string, Array<[number, number]>> = {
      user: [[5, 51]],
      org: [[5, 52]],
      marketing_support_list_download_grant: [[5, 53]],
    }
    for (const [type] of straight) table[type] = [[5, 99]]
    await maps(table)
    await auditLog(straight.map(([type]) => ({ type, id: 5 })))
    await run([audit], { rules: straight.map(([type, from]) => lookup(type, from)) })
    expect(await resourceIds()).toEqual(straight.map(([, , next]) => next))
  })

  it('uses the patient map for a device id that also matches a device', async () => {
    await maps({
      cdr_patient: [[5, 50]],
      cdr_patient_device: [
        [5, 90],
        [6, 91],
      ],
    })
    await auditLog([
      { type: 'cdr_patient_device', id: 5 },
      { type: 'cdr_patient_device', id: 6 },
    ])
    const tallies = await run([audit], { rules: [lookup('cdr_patient_device', 'cdr_patient')] })
    expect(await resourceIds()).toEqual([50, null])
    expect(tallies).toEqual([{ table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 }])
  })

  it('sends a visit list through the patient and a visit create through the visit', async () => {
    const rows: AuditRow[] = [
      { type: 'cdr_visit', action: 'cdr_visit.list', id: 5 },
      { type: 'cdr_visit', action: 'cdr_visit.create', id: 5 },
    ]
    await maps({ cdr_patient: [[5, 50]], cdr_visit: [[5, 70]], org: [[5, 8]] })
    await auditLog(rows)
    await run([audit], {
      rules: [lookup('cdr_visit', 'cdr_patient', { when_action: 'cdr_visit.list' })],
    })
    expect(await resourceIds()).toEqual([50, 70])
    await conn.query('UPDATE `audit_log` SET `resource_id` = 5')
    await run([audit], {
      rules: [
        lookup('cdr_visit', 'org'),
        lookup('cdr_visit', 'cdr_patient', { when_action: 'cdr_visit.list' }),
      ],
    })
    expect(await resourceIds()).toEqual([50, 8])
  })

  it('uses the item map on a hit and the org map on a miss', async () => {
    await maps({
      scheduled_work_item: [[5, 15]],
      org: [
        [5, 8],
        [6, 16],
      ],
    })
    await auditLog([
      { type: 'scheduled_work_item', action: 'scheduled_work.run', id: 5 },
      { type: 'scheduled_work_item', action: 'scheduled_work.enqueue', id: 6 },
    ])
    await run([audit], {
      rules: [lookup('scheduled_work_item', 'scheduled_work_item', { else_lookup: 'org' })],
    })
    expect(await resourceIds()).toEqual([15, 16])
  })

  it('prefers the connection map over the org map', async () => {
    await maps({
      noah_es_connection: [[5, 25]],
      org: [
        [5, 8],
        [7, 17],
      ],
    })
    await auditLog([
      { type: 'noah_es_connection', id: 5 },
      { type: 'noah_es_connection', id: 7 },
    ])
    await run([audit], {
      rules: [lookup('noah_es_connection', 'noah_es_connection', { else_lookup: 'org' })],
    })
    expect(await resourceIds()).toEqual([25, 17])
  })

  it('clears a missing connection or measure on both sources', async () => {
    for (const source of ['local', 'prod-clone'] as const) {
      await conn.query('DROP TABLE IF EXISTS `audit_log`')
      await conn.query('DELETE FROM `_sanitize_idmap`')
      await maps({
        org_ehr_connection: [[9, 90]],
        org: [
          [5, 15],
          [6, 16],
        ],
        cdr_patient_measure: [[9, 91]],
        cdr_patient_device: [[6, 77]],
      })
      await auditLog([
        { type: 'org_ehr_connection', id: 5 },
        { type: 'cdr_patient_measure', id: 6 },
      ])
      const tallies = await run([audit], { source })
      expect(await resourceIds()).toEqual([null, null])
      expect(tallies).toEqual([
        { table: 'audit_log', column: 'resource_id', cleared: 2, deleted: 0 },
      ])
    }
  })

  it('stops, without a write, when missing resource ids pass the ceiling', async () => {
    await maps({ org_ehr_connection: [[99999, 1]] })
    await auditLog(
      Array.from({ length: 1001 }, (_, index) => ({ type: 'org_ehr_connection', id: index + 1 })),
    )
    await expect(run([audit], { source: 'prod-clone' })).rejects.toThrow(
      /orphan foreign key audit_log.resource_id count=1001/,
    )
    expect((await resourceIds()).slice(0, 3)).toEqual([1, 2, 3])
  })

  it('keeps a setting key, clears a deleted resource id, and aborts an empty surrogate map', async () => {
    const rules = [
      { resource_type: 'platform_setting', action: 'keep' as const, notes: 'Setting key.' },
    ]
    const entries = [
      entry({ table: 'platform_setting', action: 'keep', class: 'safe' }),
      entry({ table: 'assistant_oauth_grant', action: 'delete_rows', class: 'delete_rows' }),
      audit,
    ]
    const schema = schemaOf([
      { table: 'platform_setting', column: 'id', nullable: false, key: 'PRI' },
      { table: 'assistant_oauth_grant', column: 'id', nullable: false, key: 'PRI' },
      { table: 'audit_log', column: 'id', nullable: false, key: 'PRI' },
      { table: 'audit_log', column: 'resource_id', nullable: true },
    ])
    for (const source of ['local', 'prod-clone'] as const) {
      await conn.query('DROP TABLE IF EXISTS `audit_log`')
      await auditLog([
        { type: 'platform_setting', id: 77 },
        { type: 'assistant_oauth_grant', id: 88 },
      ])
      const tallies = await run(entries, { source, schema, rules })
      expect(await resourceIds()).toEqual([77, null])
      expect(tallies).toEqual([
        { table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 },
      ])
    }
    await conn.query('DROP TABLE IF EXISTS `audit_log`')
    await auditLog([{ type: 'org', id: 10 }])
    const orgOnly = schemaOf([{ table: 'org', column: 'id', nullable: false, key: 'PRI' }])
    await expect(
      run([{ ...audit, orphan_policy: undefined }], {
        source: 'prod-clone',
        schema: orgOnly,
        rules,
      }),
    ).rejects.toThrow(/empty id map audit_log.resource_id/)
  })

  it('clears a resource type whose codebook table is delete_rows', async () => {
    await auditLog([{ type: 'organization', id: 10 }])
    const schema = schemaOf([{ table: 'org', column: 'id', nullable: false, key: 'PRI' }])
    const tallies = await run(
      [
        entry({ table: 'org', action: 'delete_rows', class: 'delete_rows' }),
        { ...audit, orphan_policy: undefined },
      ],
      { source: 'prod-clone', schema },
    )
    expect(await resourceIds()).toEqual([null])
    expect(tallies).toEqual([{ table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 }])
  })

  describe('host ids', () => {
    async function documents(rows: Array<[number, number, number]>): Promise<void> {
      await conn.query(
        'CREATE TABLE `document` (`id` BIGINT NOT NULL PRIMARY KEY, `host_type` TINYINT UNSIGNED NOT NULL, `host_id` INT NOT NULL)',
      )
      for (const [id, type, hostId] of rows) {
        await conn.query('INSERT INTO `document` (`id`, `host_type`, `host_id`) VALUES (?, ?, ?)', [
          id,
          type,
          hostId,
        ])
      }
    }

    async function hostRows(): Promise<Array<{ id: number; host_id: number | null }>> {
      const [rows] = await conn.query('SELECT `id`, `host_id` FROM `document` ORDER BY `id`')
      return rows as Array<{ id: number; host_id: number | null }>
    }

    it('maps each host through its own table', async () => {
      await maps({ org: [[10, 2]], location: [[10, 3]] })
      await documents([
        [1, 1, 10],
        [2, 2, 10],
      ])
      await run([host()])
      expect(await hostRows()).toEqual([
        { id: 1, host_id: 2 },
        { id: 2, host_id: 3 },
      ])
    })

    it('aborts a missing host id and an empty parent map', async () => {
      await maps({ org: [[1, 2]] })
      await documents([[1, 1, 99]])
      await expect(run([host()])).rejects.toThrow(/orphan foreign key document.host_id count=1/)
      await conn.query('DELETE FROM `_sanitize_idmap`')
      await conn.query('UPDATE `document` SET `host_id` = 10')
      const schema = schemaOf([{ table: 'org', column: 'id', nullable: false, key: 'PRI' }])
      await expect(run([host()], { schema })).rejects.toThrow(/empty id map document.host_id/)
    })

    it('deletes an orphan host row when the policy says delete_row', async () => {
      await maps({ org: [[10, 2]] })
      await documents([
        [1, 1, 10],
        [9, 1, 99],
      ])
      const tallies = await run([host('delete_row')])
      expect(await hostRows()).toEqual([{ id: 1, host_id: 2 }])
      expect(tallies).toEqual([{ table: 'document', column: 'host_id', cleared: 0, deleted: 1 }])
    })

    it('refuses to clear a required host id, and writes nothing', async () => {
      await maps({ org: [[10, 2]] })
      await documents([
        [1, 1, 10],
        [9, 1, 99],
      ])
      const schema = schemaOf([{ table: 'document', column: 'host_id', nullable: false }])
      await expect(run([host('clear')], { source: 'prod-clone', schema })).rejects.toThrow(
        /clear on required column document.host_id/,
      )
      expect(await hostRows()).toEqual([
        { id: 1, host_id: 10 },
        { id: 9, host_id: 99 },
      ])
    })

    it('stops on a host_type outside the codebook', async () => {
      await maps({ org: [[10, 2]] })
      await documents([[1, 99, 10]])
      await expect(run([host()])).rejects.toThrow(/unknown host_type 99 on document_host/)
    })
  })
})
