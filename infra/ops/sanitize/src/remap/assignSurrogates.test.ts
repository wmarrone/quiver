import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import {
  assignSurrogates,
  compareRank,
  integerLimit,
  offsetOverflows,
  permutationOf,
  permutationTables,
  planIds,
} from './assignSurrogates.js'

const pepper = 'appendix-test-pepper'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return {
    semantic_role: 'quiver_surrogate',
    identifies: 'organization',
    notes: 'fixture',
    ...partial,
  }
}

function scripted(steps: unknown[][], failAt?: string): SqlConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    async query(text: string, params?: unknown[]) {
      sql.push(text)
      if (failAt !== undefined && text.includes(failAt)) throw new Error('boom')
      return [steps.shift() ?? [], params === undefined ? [] : []]
    },
  }
}

describe('surrogate permutation', () => {
  it('maps org ids 10, 20, 30 to 2, 3, 1', () => {
    const mapped = permutationOf(pepper, 'org', ['10', '20', '30'])
    expect(mapped.get('10')).toBe('2')
    expect(mapped.get('20')).toBe('3')
    expect(mapped.get('30')).toBe('1')
    expect(permutationOf(pepper, 'org', ['10', '20', '30'])).toEqual(mapped)
    expect(permutationOf('other-pepper', 'org', ['10', '20', '30'])).not.toEqual(mapped)
    const deltas = ['10', '20', '30'].map((id) => Number(mapped.get(id)) - Number(id))
    expect(new Set(deltas).size).toBe(3)
  })

  it('orders equal keys by id', () => {
    expect(compareRank({ key: 'a', id: '2' }, { key: 'b', id: '1' })).toBe(-1)
    expect(compareRank({ key: 'b', id: '1' }, { key: 'a', id: '2' })).toBe(1)
    expect(compareRank({ key: 'a', id: '1' }, { key: 'a', id: '2' })).toBe(-1)
    expect(compareRank({ key: 'a', id: '2' }, { key: 'a', id: '1' })).toBe(1)
    expect(compareRank({ key: 'a', id: '2' }, { key: 'a', id: '2' })).toBe(0)
  })

  it('checks integer limits before any write', () => {
    expect(integerLimit('int')).toBe(2147483647n)
    expect(integerLimit('int unsigned')).toBe(4294967295n)
    expect(integerLimit('bigint')).toBe(9223372036854775807n)
    expect(offsetOverflows(1073741823n, 'int')).toBe(false)
    expect(offsetOverflows(1073741824n, 'int')).toBe(true)
    expect(() => integerLimit('decimal(10,0)')).toThrow(/unsupported id type/)
    expect(planIds(pepper, 'org', [], 'int')).toEqual({ table: 'org', offset: '0', pairs: [] })
    expect(() => planIds(pepper, 'org', ['0'], 'int')).toThrow(/non-positive id on org/)
    expect(() => planIds(pepper, 'wide', ['2000000000'], 'int')).toThrow(
      /surrogate offset overflows wide/,
    )
    const plan = planIds(pepper, 'org', ['10', '20', '30'], 'int')
    expect(plan.offset).toBe('30')
    expect(plan.pairs).toHaveLength(3)
  })

  it('permutes only a single-column primary key named id', () => {
    const schema: LiveSchema = {
      columns: [],
      indexes: [
        { table: 'org', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
        {
          table: 'cdr_org_ingest_lease',
          indexName: 'PRIMARY',
          column: 'org_id',
          nonUnique: false,
          seq: 1,
        },
      ],
      foreignKeys: [],
      triggers: [],
    }
    const entries = [
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'cdr_org_ingest_lease',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
      entry({ table: 'org', column: 'name', action: 'keep' }),
    ]
    expect(permutationTables(schema, entries)).toEqual(['org'])
  })

  it('rolls back when a write fails and skips overflow before updates', async () => {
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
          table: 'empty',
          column: 'id',
          dataType: 'int',
          columnType: 'int',
          characterMaximumLength: null,
          extra: 'auto_increment',
          nullable: false,
          columnKey: 'PRI',
        },
      ],
      indexes: [
        { table: 'org', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
        { table: 'empty', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
      ],
      foreignKeys: [],
      triggers: [],
    }
    const entries = [
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 'empty',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ]
    const ok = scripted([[{ run_id: 'run' }], [{ id: 10 }, { id: 20 }, { id: 30 }], []])
    await assignSurrogates(ok, schema, entries, pepper, 'run')
    expect(ok.sql.some((sql) => sql.startsWith('UPDATE `org` SET `id`'))).toBe(true)
    expect(ok.sql.some((sql) => sql.includes('AUTO_INCREMENT'))).toBe(true)
    expect(ok.sql.some((sql) => sql.includes('ALTER TABLE `empty`'))).toBe(true)
    expect(ok.sql.some((sql) => sql.includes('UPDATE `empty`'))).toBe(false)
    const overflow = scripted([[{ run_id: 'run' }], [{ id: 2000000000 }]])
    const overflowSchema: LiveSchema = {
      ...schema,
      columns: schema.columns.filter((column) => column.table === 'org'),
      indexes: schema.indexes.filter((index) => index.table === 'org'),
    }
    await expect(
      assignSurrogates(
        overflow,
        overflowSchema,
        [
          entry({
            table: 'org',
            column: 'id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/overflows org/)
    expect(overflow.sql.some((sql) => sql.startsWith('UPDATE'))).toBe(false)
    const failing = scripted([[{ run_id: 'run' }], [{ id: 10 }]], 'INSERT INTO')
    await expect(
      assignSurrogates(
        failing,
        overflowSchema,
        [
          entry({
            table: 'org',
            column: 'id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/boom/)
    expect(failing.sql.some((sql) => sql === 'ROLLBACK')).toBe(true)
    expect(ok.sql.some((sql) => sql.includes('idx_sanitize_idmap_new'))).toBe(false)
    expect(ok.sql).toContain('SET unique_checks = 0')
    expect(ok.sql.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
    const duplicate: SqlConn = {
      async query(text: string) {
        if (text.includes('_sanitize_idmap') && text.includes('HAVING COUNT'))
          return [[{ table_name: 'org' }], []]
        if (text.includes('HAVING COUNT')) return [[], []]
        if (text.includes('SELECT `id`')) return [[{ id: 10 }], []]
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        return [[], []]
      },
    }
    await expect(
      assignSurrogates(
        duplicate,
        overflowSchema,
        [
          entry({
            table: 'org',
            column: 'id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/duplicate surrogate/)
    const indexed: SqlConn = {
      async query(text: string) {
        if (text.includes('HAVING COUNT') && !text.includes('_sanitize_idmap'))
          return [[{ id: 1 }], []]
        if (text.includes('SELECT `id`')) return [[{ id: 10 }], []]
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        return [[], []]
      },
    }
    await expect(
      assignSurrogates(
        indexed,
        overflowSchema,
        [
          entry({
            table: 'org',
            column: 'id',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
          }),
        ],
        pepper,
        'run',
      ),
    ).rejects.toThrow(/duplicate unique org.PRIMARY/)
  })

  it('does not treat null unique-index values as a collision', async () => {
    const sql: string[] = []
    const conn: SqlConn = {
      async query(text: string) {
        sql.push(text)
        if (text.includes('HAVING COUNT') && !text.includes('_sanitize_idmap')) return [[], []]
        if (text.includes('SELECT `id`')) return [[{ id: 10 }], []]
        if (text.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        return [[], []]
      },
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
      ],
      indexes: [
        { table: 'org', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
        {
          table: 'org',
          indexName: 'UQ_org_ehr_system_practice',
          column: 'ehr_system',
          nonUnique: false,
          seq: 1,
        },
        {
          table: 'org',
          indexName: 'UQ_org_ehr_system_practice',
          column: 'ehr_practice_id',
          nonUnique: false,
          seq: 2,
        },
      ],
      foreignKeys: [],
      triggers: [],
    }
    await assignSurrogates(
      conn,
      schema,
      [
        entry({
          table: 'org',
          column: 'id',
          action: 'structural_remap',
          remap_format: 'surrogate_int',
        }),
      ],
      pepper,
      'run',
    )
    const check = sql.find((text) => text.includes('ehr_system'))
    expect(check).toContain('`ehr_system` IS NOT NULL')
    expect(check).toContain('`ehr_practice_id` IS NOT NULL')
  })
})
