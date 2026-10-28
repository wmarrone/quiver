import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { applyRemap, remapStatements } from './applyRemap.js'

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
      /dangling foreign key count 2/,
    )
    expect(bad).toContain('START TRANSACTION')
    expect(bad.indexOf('ROLLBACK')).toBeGreaterThan(bad.indexOf('START TRANSACTION'))
    expect(bad.includes('COMMIT')).toBe(false)
    expect(bad.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
    const good: string[] = []
    const goodConn: SqlConn = {
      async query(sql: string) {
        good.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
        return [[], []]
      },
    }
    await applyRemap(goodConn, schema, entries, 'run')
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
})
