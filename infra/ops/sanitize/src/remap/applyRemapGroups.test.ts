import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveColumn, LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { applyRemap, groupByTable, remapStatements } from './applyRemap.js'

// QVR-256 slice 5: one write and one dangling check per table for the non-unique columns.

function column(table: string, name: string, key = ''): LiveColumn {
  return {
    table,
    column: name,
    dataType: 'int',
    columnType: 'int',
    characterMaximumLength: null,
    extra: '',
    nullable: true,
    columnKey: key,
  }
}

const schema: LiveSchema = {
  columns: [
    column('org', 'id', 'PRI'),
    column('location', 'id', 'PRI'),
    column('child', 'org_id'),
    column('child', 'billing_org_id'),
    column('child', 'location_id'),
    column('child', 'lease_org_id', 'UNI'),
    column('other', 'org_id'),
  ],
  indexes: [
    { table: 'org', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
    { table: 'location', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
    { table: 'child', indexName: 'uq_lease', column: 'lease_org_id', nonUnique: false, seq: 1 },
  ],
  foreignKeys: [
    { table: 'child', column: 'org_id', referencedTable: 'org', referencedColumn: 'id' },
    { table: 'child', column: 'billing_org_id', referencedTable: 'org', referencedColumn: 'id' },
    { table: 'child', column: 'lease_org_id', referencedTable: 'org', referencedColumn: 'id' },
    { table: 'other', column: 'org_id', referencedTable: 'org', referencedColumn: 'id' },
  ],
  triggers: [],
}

function remap(
  table: string,
  columnName: string,
  format: 'surrogate_int' | 'sentinel_location' = 'surrogate_int',
): MapEntry {
  return {
    table,
    column: columnName,
    action: 'structural_remap',
    remap_format: format,
    semantic_role: 'quiver_surrogate',
    identifies: 'none',
    notes: 'fixture',
  }
}

const childEntries = [
  remap('child', 'org_id'),
  remap('child', 'billing_org_id'),
  remap('child', 'location_id', 'sentinel_location'),
]

const isCheck = (sql: string): boolean => sql.startsWith('SELECT SUM(') || sql.includes('COUNT(*)')

describe('apply remap: one pass per table (QVR-256 slice 5)', () => {
  it('writes the non-unique keys of a table in one statement and checks them in one query', () => {
    const statements = remapStatements(schema, childEntries)
    const writes = statements.filter((statement) => statement.sql.startsWith('UPDATE'))
    expect(writes).toHaveLength(1)
    const write = writes[0]
    // Two keys to one domain and one to another, each with its own alias of the id map.
    expect(write?.sql.match(/LEFT JOIN `_sanitize_idmap` AS m\d/g)).toHaveLength(3)
    expect(write?.params).toEqual(['org', 'org', 'location'])
    // A row with no match is untouched, so NULL and sentinel values stay as they are.
    expect(write?.sql).toContain('IF(m0.old_id IS NULL, c.`org_id`, m0.new_id)')
    expect(write?.sql).toContain('WHERE m0.old_id IS NOT NULL OR m1.old_id IS NOT NULL')
    expect(write?.sql).toContain('c.`location_id` NOT IN (-1, 0)')
    const checks = statements.filter((statement) => isCheck(statement.sql))
    expect(checks).toHaveLength(1)
    expect(checks[0]?.countLabels).toEqual([
      'child.org_id',
      'child.billing_org_id',
      'child.location_id',
    ])
    expect(checks[0]?.sql.match(/LEFT JOIN/g)).toHaveLength(3)
    expect(checks[0]?.sql).toContain('`location_id` NOT IN (-1, 0)')
  })

  it('keeps a lone column as it was, and a unique column as three steps with its own check', () => {
    const lone = remapStatements(schema, [remap('other', 'org_id')])
    expect(lone.map((statement) => statement.sql.split(' ')[0])).toEqual(['UPDATE', 'SELECT'])
    expect(lone[1]?.sql).toContain('COUNT(*)')
    const unique = remapStatements(schema, [remap('child', 'lease_org_id')])
    expect(unique.map((statement) => statement.kind)).toEqual(['offset', 'add', 'place', undefined])
    expect(unique[3]?.sql).toContain('COUNT(*)')
  })

  it('splits a table with more than eight keys into groups of eight', () => {
    const many = groupByTable(
      Array.from({ length: 9 }, (_, index) => ({
        sql: 'UPDATE `child` SET `a` = 1',
        params: [index],
        label: `child.c${index}`,
      })),
    )
    expect(many.filter((statement) => statement.sql.startsWith('UPDATE'))).toHaveLength(2)
    const other = groupByTable([
      { sql: 'UPDATE `child` SET `a` = 1', params: [], label: 'child.a' },
      { sql: 'DELETE FROM `child`', params: [], label: 'child.a' },
    ])
    expect(other).toHaveLength(2)
  })

  it('sends one write and one check per table through a recording connection', async () => {
    const sent: string[] = []
    const conn: SqlConn = {
      async query(sql: string) {
        sent.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT SUM(')) return [[{ c0: null, c1: '0', c2: 0 }], []]
        if (sql.startsWith('SELECT COUNT')) return [[{ c: 0 }], []]
        if (sql.startsWith('UPDATE')) return [{ affectedRows: 1 }, []]
        return [[], []]
      },
    }
    await applyRemap(conn, schema, [...childEntries, remap('other', 'org_id')], 'run')
    const writes = sent.filter((sql) => sql.startsWith('UPDATE'))
    expect(writes.filter((sql) => sql.startsWith('UPDATE `child`'))).toHaveLength(1)
    expect(writes.filter((sql) => sql.startsWith('UPDATE `other`'))).toHaveLength(1)
    expect(sent.filter((sql) => sql.startsWith('SELECT SUM('))).toHaveLength(1)
  })

  it('names the first dangling column in map order, with the text a single check gives', async () => {
    const conn: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT SUM(')) return [[{ c0: '0', c1: '3', c2: '5' }], []]
        return [[], []]
      },
    }
    await expect(applyRemap(conn, schema, childEntries, 'run')).rejects.toThrow(
      /^dangling foreign key child\.billing_org_id$/,
    )
  })
})
