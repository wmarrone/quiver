import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { applyRemap, groupByTable, remapStatements } from './applyRemap.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'quiver_surrogate', identifies: 'none', notes: 'fixture', ...partial }
}

const schema: LiveSchema = {
  columns: [
    {
      table: 'org',
      column: 'id',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: 'auto_increment',
      nullable: false,
      columnKey: 'PRI',
    },
    {
      table: 'child',
      column: 'org_id',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'rpt',
      column: 'location_id',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'org_relationship',
      column: 'owner_active_target',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: 'VIRTUAL GENERATED',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'lease',
      column: 'org_id',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: '',
      nullable: false,
      columnKey: 'PRI',
    },
  ],
  indexes: [
    { table: 'org', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
    { table: 'lease', indexName: 'PRIMARY', column: 'org_id', nonUnique: false, seq: 1 },
  ],
  foreignKeys: [
    { table: 'child', column: 'org_id', referencedTable: 'org', referencedColumn: 'id' },
  ],
  triggers: [],
}

describe('apply remap', () => {
  it('joins the id map, keeps sentinels, and skips generated and own ids', () => {
    const statements = remapStatements(schema, [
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
      }),
      entry({
        table: 'rpt',
        column: 'location_id',
        action: 'structural_remap',
        remap_format: 'sentinel_location',
      }),
      entry({
        table: 'org_relationship',
        column: 'owner_active_target',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
      entry({
        table: 'lease',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
      entry({ table: 'child', column: 'name', action: 'keep' }),
    ])
    const sql = statements.map((statement) => statement.sql).join('\n')
    expect(sql).toContain('JOIN `_sanitize_idmap`')
    expect(sql).toContain('NOT IN (-1, 0)')
    expect(sql).not.toContain('owner_active_target')
    expect(sql).not.toContain('UPDATE `org`')
    expect(sql).toContain('UPDATE `lease`')
    expect(() =>
      remapStatements(schema, [
        entry({
          table: 'bare',
          column: 'org_id',
          action: 'structural_remap',
          remap_format: 'surrogate_int',
        }),
      ]),
    ).toThrow(/surrogate_int missing remap_domain bare.org_id/)
  })

  it('writes non-unique foreign keys of one table in one statement', () => {
    const orgId = schema.columns[1]
    if (orgId === undefined) throw new Error('fixture column missing')
    const two: LiveSchema = {
      ...schema,
      columns: [...schema.columns, { ...orgId, column: 'other_id' }],
      foreignKeys: [
        ...schema.foreignKeys,
        { table: 'child', column: 'other_id', referencedTable: 'org', referencedColumn: 'id' },
      ],
    }
    const statements = remapStatements(two, [
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'child',
        column: 'other_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ])
    const updates = statements.filter((statement) => statement.sql.startsWith('UPDATE'))
    expect(updates).toHaveLength(1)
    expect(updates[0]?.sql).toContain('m0')
    expect(updates[0]?.sql).toContain('m1')
    const counts = statements.filter((statement) => statement.sql.startsWith('SELECT COUNT'))
    expect(counts).toHaveLength(2)
    const sentinel = remapStatements(two, [
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'child',
        column: 'location_id',
        action: 'structural_remap',
        remap_format: 'sentinel_location',
      }),
    ])
    expect(sentinel.find((statement) => statement.sql.startsWith('UPDATE'))?.sql).toContain(
      'NOT IN (-1, 0)',
    )
    const grouped = groupByTable([
      { sql: 'UPDATE `child` SET `a` = 1', params: [], label: 'child.a' },
      { sql: 'DELETE FROM `child`', params: [], label: 'child.a' },
    ])
    expect(grouped).toHaveLength(2)
    const many = groupByTable(
      Array.from({ length: 9 }, (_, index) => ({
        sql: 'UPDATE `child` SET `a` = 1',
        params: [index],
        label: `child.c${index}`,
      })),
    )
    expect(many.filter((statement) => statement.sql.startsWith('UPDATE'))).toHaveLength(2)
  })

  it('counts a bigint affected-row value and ignores a non-numeric one', async () => {
    const entries = [
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ]
    const conn = (affected: unknown): SqlConn => ({
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
        if (sql.startsWith('UPDATE')) return [{ affectedRows: affected }, []]
        return [[], []]
      },
    })
    await applyRemap(conn(7n), schema, entries, 'run')
    await applyRemap(conn(undefined), schema, entries, 'run')
    await applyRemap(conn(Number.NaN), schema, entries, 'run')
  })

  it('rolls back a non-zero dangling count and commits zero', async () => {
    const entries = [
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ]
    const bad: string[] = []
    const badConn: SqlConn = {
      async query(sql: string) {
        bad.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT COUNT')) return [[{ c: '2' }], []]
        return [[], []]
      },
    }
    await expect(applyRemap(badConn, schema, entries, 'run')).rejects.toThrow(
      /dangling foreign key child.org_id/,
    )
    expect(bad.filter((sql) => sql === 'START TRANSACTION')).toHaveLength(2)
    expect(bad.filter((sql) => sql === 'COMMIT')).toHaveLength(1)
    expect(bad.indexOf('ROLLBACK')).toBeGreaterThan(bad.lastIndexOf('START TRANSACTION'))
    expect(bad.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
    const good: string[] = []
    const goodConn: SqlConn = {
      async query(sql: string) {
        good.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
        if (sql.startsWith('UPDATE')) return [{ affectedRows: 7 }, []]
        return [[], []]
      },
    }
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    await applyRemap(goodConn, schema, entries, 'run')
    const remap = spy.mock.calls.find((call) => call[0] === 'remap')
    expect(remap?.[1]).toMatchObject({ table: 'child', rows: 7 })
    spy.mockRestore()
    expect(good.includes('COMMIT')).toBe(true)
    expect(good.indexOf('START TRANSACTION')).toBeLessThan(good.indexOf('COMMIT'))
    expect(good.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
    const empty: string[] = []
    const emptyConn: SqlConn = {
      async query(sql: string) {
        empty.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT COUNT')) return [[{}], []]
        return [[], []]
      },
    }
    await applyRemap(emptyConn, schema, entries, 'run')
    expect(empty.includes('COMMIT')).toBe(true)
    expect(empty.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
  })

  it('commits the first table and writes no pack when the next table fails', async () => {
    const entries = [
      entry({
        table: 'child',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
      entry({
        table: 'lease',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
    ]
    const sql: string[] = []
    const conn: SqlConn = {
      async query(text: string) {
        sql.push(text)
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (text.startsWith('SELECT COUNT') && text.includes('`lease`')) return [[{ c: 2 }], []]
        if (text.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
        return [[], []]
      },
    }
    await expect(applyRemap(conn, schema, entries, 'run')).rejects.toThrow(
      /dangling foreign key lease.org_id/,
    )
    expect(sql.filter((statement) => statement === 'COMMIT')).toHaveLength(2)
    expect(sql.includes('ROLLBACK')).toBe(true)
    expect(sql.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
    const body = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../sanitizeConnection.ts'),
      'utf8',
    )
    const transformAt = body.indexOf('transformAndCheck')
    const packAt = body.lastIndexOf('await pack(')
    expect(transformAt).toBeGreaterThan(0)
    expect(packAt).toBeGreaterThan(transformAt)
  })

  it('shifts a unique column out of range before placing the new ids', async () => {
    const sql: Array<{ text: string; params?: unknown[] }> = []
    const conn: SqlConn = {
      async query(text: string, params?: unknown[]) {
        sql.push({ text, params })
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (text.startsWith('SELECT GREATEST')) return [[{ offset: '30' }], []]
        if (text.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
        return [[], []]
      },
    }
    await applyRemap(
      conn,
      schema,
      [
        entry({
          table: 'lease',
          column: 'org_id',
          action: 'structural_remap',
          remap_format: 'surrogate_int',
          remap_domain: 'org',
        }),
      ],
      'run',
    )
    const add = sql.find((item) => item.text.includes('org_id` = `org_id` + ?'))
    const place = sql.find((item) => item.text.includes('old_id = c.`org_id` - ?'))
    expect(add?.params).toEqual([30])
    expect(place?.params).toEqual(['org', 30])
  })

  it('treats a numeric offset as a shift and a blank offset as no shift', async () => {
    const lease = [
      entry({
        table: 'lease',
        column: 'org_id',
        action: 'structural_remap' as const,
        remap_format: 'surrogate_int' as const,
        remap_domain: 'org',
      }),
    ]
    for (const offset of [30, null, 'nope']) {
      const seen: string[] = []
      const conn: SqlConn = {
        async query(text: string) {
          seen.push(text)
          if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
          if (text.startsWith('SELECT GREATEST')) return [[{ offset }], []]
          if (text.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
          return [[], []]
        },
      }
      await applyRemap(conn, schema, lease, 'run')
      const shifted = seen.some((text) => text.includes('org_id` = `org_id` + ?'))
      expect(shifted).toBe(offset === 30)
    }
  })

  it('aborts an orphan instead of altering a required column', async () => {
    const sql: string[] = []
    const conn: SqlConn = {
      async query(text: string) {
        sql.push(text)
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (text.includes('orphan_count')) return [[{ orphan_count: 1 }], []]
        if (text.includes('idmap_count')) return [[{ idmap_count: 3 }], []]
        if (text.includes('present_count')) return [[{ present_count: 1 }], []]
        if (text.includes('row_count')) return [[{ row_count: 4 }], []]
        return [[], []]
      },
    }
    await expect(
      applyRemap(
        conn,
        schema,
        [
          entry({
            table: 'lease',
            column: 'org_id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
            remap_domain: 'org',
          }),
        ],
        'run',
      ),
    ).rejects.toThrow(/orphan foreign key lease.org_id count=1/)
    expect(sql.some((text) => text.startsWith('ALTER TABLE'))).toBe(false)
    expect(sql).toContain('ROLLBACK')
  })

  it('aborts a real foreign key on a prod clone even when the policy says clear', async () => {
    const conn: SqlConn = {
      async query(text: string) {
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (text.includes('orphan_count')) return [[{ orphan_count: 2 }], []]
        if (text.includes('idmap_count')) return [[{ idmap_count: 3 }], []]
        if (text.includes('present_count')) return [[{ present_count: 2 }], []]
        if (text.includes('row_count')) return [[{ row_count: 10 }], []]
        return [[], []]
      },
    }
    const child = entry({
      table: 'child',
      column: 'org_id',
      action: 'structural_remap',
      remap_format: 'surrogate_int',
      remap_domain: 'org',
      orphan_policy: 'clear',
      sources: ['local'],
    })
    await expect(applyRemap(conn, schema, [child], 'run', 'prod-clone')).rejects.toThrow(
      /orphan foreign key child.org_id count=2/,
    )
  })

  it('clears a local-only orphan and aborts when the id map was never built', async () => {
    const sql: string[] = []
    const conn: SqlConn = {
      async query(text: string) {
        sql.push(text)
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (text.includes('orphan_count')) return [[{ orphan_count: 1 }], []]
        if (text.includes('idmap_count')) return [[{ idmap_count: 3 }], []]
        if (text.includes('present_count')) return [[{ present_count: 1 }], []]
        if (text.includes('row_count')) return [[{ row_count: 4 }], []]
        return [[], []]
      },
    }
    await applyRemap(
      conn,
      schema,
      [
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
      ],
      'run',
      'local',
    )
    expect(sql.some((text) => text.startsWith('UPDATE `child`') && text.includes('NULL'))).toBe(
      true,
    )
    expect(sql).toContain('COMMIT')
    const empty: SqlConn = {
      async query(text: string) {
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (text.includes('idmap_count')) return [[{ idmap_count: 0 }], []]
        if (text.includes('present_count')) return [[{ present_count: 4 }], []]
        return [[], []]
      },
    }
    await expect(
      applyRemap(
        empty,
        schema,
        [
          entry({
            table: 'child',
            column: 'org_id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
            remap_domain: 'org',
            orphan_policy: 'clear',
          }),
        ],
        'run',
      ),
    ).rejects.toThrow(/empty id map child.org_id/)
  })
})
