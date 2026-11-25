import { describe, expect, it } from 'vitest'
import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { applyPolymorphic } from './polymorphic.js'

// The semantics are pinned on MySQL in polymorphicSql.integration.test.ts. These tests pin what the
// code decides from the counts it reads: which statements run, in what order, and when it stops.

interface Script {
  /** Rows in the table, for the orphan ceiling. */
  rows?: number
  /** Domains the GROUP BY check reports as missing, with a count. */
  missing?: Array<{ domain: string; orphan_count: number }>
  /** Ids the type-unlisted permutation reads. */
  unlisted?: number[]
  /** Rows loaded in an id map, by domain. */
  loaded?: Record<string, number>
  /** The count of rows no map could place. */
  orphans?: number
  /** The count of rows the clear rules reach. */
  cleared?: number
  /** A host_type outside the codebook. */
  badHostType?: number
}

function scripted(script: Script): {
  conn: SqlConn
  calls: Array<{ sql: string; params: unknown[] }>
} {
  const calls: Array<{ sql: string; params: unknown[] }> = []
  const conn: SqlConn = {
    async query(sql: string, params: unknown[] = []) {
      calls.push({ sql, params })
      if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
      if (sql.includes('AS row_count')) return [[{ row_count: script.rows ?? 10 }], []]
      if (sql.includes('`host_type` AS host_type')) {
        return [script.badHostType === undefined ? [] : [{ host_type: script.badHostType }], []]
      }
      if (sql.includes('GROUP BY')) return [script.missing ?? [], []]
      if (sql.startsWith('SELECT DISTINCT c.`resource_id`')) {
        return [(script.unlisted ?? []).map((id) => ({ id })), []]
      }
      if (sql.includes('FROM `_sanitize_idmap` WHERE `table_name` = ?')) {
        return [[{ orphan_count: script.loaded?.[String(params[0])] ?? 0 }], []]
      }
      if (
        sql.includes('AS orphan_count') &&
        sql.includes('is_clear') &&
        !sql.includes('JOIN `_sanitize_idmap`')
      ) {
        return [[{ orphan_count: script.cleared ?? 0 }], []]
      }
      if (sql.includes('AS orphan_count')) return [[{ orphan_count: script.orphans ?? 0 }], []]
      return [[], []]
    },
  }
  return { conn, calls }
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const host = (partial: Partial<MapEntry> = {}): MapEntry =>
  entry({
    table: 'document',
    column: 'host_id',
    action: 'structural_remap',
    remap_format: 'host_id',
    remap_domain: 'document_host',
    ...partial,
  })

const audit = (partial: Partial<MapEntry> = {}): MapEntry =>
  entry({
    table: 'audit_log',
    column: 'resource_id',
    action: 'structural_remap',
    remap_format: 'resource_id',
    ...partial,
  })

function schemaOf(
  tables: string[],
  required: Array<{ table: string; column: string }> = [],
): LiveSchema {
  return {
    columns: [
      ...tables.map((table) => ({
        table,
        column: 'id',
        dataType: 'int',
        columnType: 'int',
        characterMaximumLength: null,
        extra: '',
        nullable: false,
        columnKey: 'PRI',
      })),
      ...required.map(({ table, column }) => ({
        table,
        column,
        dataType: 'int',
        columnType: 'int',
        characterMaximumLength: null,
        extra: '',
        nullable: false,
        columnKey: '',
      })),
    ],
    indexes: [],
    foreignKeys: [],
    triggers: [],
  }
}

const run = (
  conn: SqlConn,
  entries: MapEntry[],
  options: {
    source?: 'local' | 'prod-clone'
    schema?: LiveSchema
    rules?: readonly AuditResourceRule[]
  } = {},
) => applyPolymorphic(conn, entries, 'pepper', 'run', options.source, options.schema, options.rules)

const writes = (calls: Array<{ sql: string }>): string[] =>
  calls
    .map((call) => call.sql)
    .filter((sql) => /^(UPDATE|DELETE)/.test(sql) && !sql.startsWith('DELETE FROM `_sanitize_'))

describe('host id remap statements', () => {
  it('writes the mapped ids in one statement when nothing is orphaned', async () => {
    const { conn, calls } = scripted({})
    const tallies = await run(conn, [host(), entry({ table: 'skip', action: 'keep' })])
    expect(tallies).toEqual([])
    const statements = writes(calls)
    expect(statements).toHaveLength(1)
    expect(statements[0]).toContain('SET c.`host_id` = m.new_id WHERE m.old_id IS NOT NULL')
    expect(statements[0]).toContain("CASE c.`host_type` WHEN 1 THEN 'org'")
  })

  it('does nothing for a host entry with no column or no codebook', async () => {
    const { conn, calls } = scripted({})
    await run(conn, [host({ remap_domain: undefined }), host({ column: undefined })])
    expect(writes(calls)).toEqual([])
  })

  it('clears orphans before it writes, and tallies them', async () => {
    const { conn, calls } = scripted({ orphans: 2 })
    const tallies = await run(conn, [host({ orphan_policy: 'clear' })])
    expect(tallies).toEqual([{ table: 'document', column: 'host_id', cleared: 2, deleted: 0 }])
    const statements = writes(calls)
    expect(statements[0]).toContain(
      'SET c.`host_id` = NULL WHERE c.`host_id` IS NOT NULL AND m.old_id IS NULL',
    )
    expect(statements[1]).toContain('SET c.`host_id` = m.new_id')
  })

  it('deletes orphan rows when the policy says delete_row', async () => {
    const { conn, calls } = scripted({ orphans: 1 })
    const tallies = await run(conn, [host({ orphan_policy: 'delete_row' })])
    expect(tallies).toEqual([{ table: 'document', column: 'host_id', cleared: 0, deleted: 1 }])
    expect(writes(calls)[0]).toMatch(/^DELETE c FROM `document` AS c/)
  })

  it('stops on an orphan with no policy, and on one past the ceiling', async () => {
    await expect(run(scripted({ orphans: 1 }).conn, [host()])).rejects.toThrow(
      /orphan foreign key document.host_id count=1/,
    )
    await expect(
      run(scripted({ orphans: 11 }).conn, [host({ orphan_policy: 'clear', orphan_limit: 10 })]),
    ).rejects.toThrow(/count=11/)
  })

  it('refuses to clear a required column and writes nothing', async () => {
    const { conn, calls } = scripted({ orphans: 1 })
    await expect(
      run(conn, [host({ orphan_policy: 'clear' })], {
        schema: schemaOf([], [{ table: 'document', column: 'host_id' }]),
      }),
    ).rejects.toThrow(/clear on required column document.host_id/)
    expect(writes(calls)).toEqual([])
  })

  it('stops on a host_type outside the codebook, and on an unknown codebook', async () => {
    await expect(run(scripted({ badHostType: 99 }).conn, [host()])).rejects.toThrow(
      /unknown host_type 99 on document_host/,
    )
    await expect(run(scripted({}).conn, [host({ remap_domain: 'other' })])).rejects.toThrow(
      /unknown host codebook other/,
    )
  })

  it('stops when a live, unpermuted parent has no id map, and goes on when one is loaded', async () => {
    const schema = schemaOf(['org'])
    const missing = [{ domain: 'org', orphan_count: 3 }]
    await expect(
      run(scripted({ missing }).conn, [host({ orphan_policy: 'clear' })], { schema }),
    ).rejects.toThrow(/empty id map document.host_id/)
    const loaded = scripted({ missing, loaded: { org: 4 }, orphans: 3 })
    await expect(run(loaded.conn, [host({ orphan_policy: 'clear' })], { schema })).resolves.toEqual(
      [{ table: 'document', column: 'host_id', cleared: 3, deleted: 0 }],
    )
  })
})

const lookup = (
  type: string,
  table: string,
  extra: Partial<AuditResourceRule> = {},
): AuditResourceRule => ({
  action: 'lookup',
  notes: type,
  resource_type: type,
  lookup: table,
  ...extra,
})

describe('audit resource id statements', () => {
  it('skips an entry with no column', async () => {
    const { conn, calls } = scripted({})
    expect(await run(conn, [audit({ column: undefined })])).toEqual([])
    expect(writes(calls)).toEqual([])
  })

  it('loads the type table, permutes the unlisted ids, and writes through the map', async () => {
    const { conn, calls } = scripted({ unlisted: [42, 43] })
    const tallies = await run(conn, [audit({ orphan_policy: 'clear' })])
    expect(tallies).toEqual([])
    const insertTypes = calls.filter((call) => call.sql.includes('INTO `_sanitize_audit_type`'))
    expect(insertTypes.length).toBeGreaterThan(0)
    const unlisted = calls.find((call) => call.sql.includes('ON DUPLICATE KEY UPDATE'))
    expect(unlisted?.params).toEqual(expect.arrayContaining(['audit_unlisted', '42', '43']))
    const statements = writes(calls)
    expect(statements.at(-1)).toContain('SET c.`resource_id` = m.new_id')
    expect(statements.some((sql) => sql.includes('= NULL'))).toBe(false)
  })

  it('loads a long unlisted id list in more than one statement', async () => {
    const ids = Array.from({ length: 5001 }, (_, index) => index + 1)
    const { conn, calls } = scripted({ unlisted: ids })
    await run(conn, [audit({ orphan_policy: 'clear' })])
    expect(calls.filter((call) => call.sql.includes('ON DUPLICATE KEY UPDATE'))).toHaveLength(2)
  })

  it('writes one statement per lookup, with the else map as a fallback', async () => {
    const { conn, calls } = scripted({})
    await run(conn, [audit({ orphan_policy: 'clear' })], {
      rules: [
        lookup('cdr_visit', 'cdr_patient', { when_action: 'cdr_visit.list' }),
        lookup('scheduled_work_item', 'scheduled_work_item', { else_lookup: 'org' }),
      ],
    })
    const statements = writes(calls)
    expect(
      statements.filter((sql) => sql.includes('SET c.`resource_id` = ml.new_id')),
    ).toHaveLength(1)
    expect(
      statements.filter((sql) =>
        sql.includes('SET c.`resource_id` = COALESCE(ml.new_id, me.new_id)'),
      ),
    ).toHaveLength(1)
    expect(statements.at(-1)).toContain('SET c.`resource_id` = m.new_id')
  })

  it('clears orphans in every target, then the rows the clear rules reach', async () => {
    const { conn, calls } = scripted({ orphans: 2, cleared: 3 })
    const tallies = await run(conn, [audit({ orphan_policy: 'clear' })], {
      rules: [lookup('cdr_visit', 'cdr_patient')],
    })
    expect(tallies).toEqual([
      { table: 'audit_log', column: 'resource_id', cleared: 3, deleted: 0 },
      { table: 'audit_log', column: 'resource_id', cleared: 4, deleted: 0 },
    ])
    const statements = writes(calls)
    expect(statements.filter((sql) => sql.includes('= NULL'))).toHaveLength(3)
    expect(statements.at(-1)).toMatch(
      /SET c\.`resource_id` = NULL WHERE c\.`resource_id` IS NOT NULL AND COALESCE\(t\.`is_clear`/,
    )
  })

  it('deletes orphan rows when the policy says delete_row', async () => {
    const { conn, calls } = scripted({ orphans: 1 })
    const tallies = await run(conn, [audit({ orphan_policy: 'delete_row' })])
    expect(tallies).toEqual([{ table: 'audit_log', column: 'resource_id', cleared: 0, deleted: 1 }])
    expect(writes(calls)[0]).toMatch(/^DELETE c FROM `audit_log`/)
  })

  it('treats a deleted unlisted codebook as a clear for every unlisted type', async () => {
    const { conn, calls } = scripted({ cleared: 1 })
    await run(conn, [
      audit({ orphan_policy: 'clear' }),
      entry({ table: 'audit_unlisted', action: 'delete_rows', class: 'delete_rows' }),
    ])
    expect(calls.some((call) => call.sql.includes('COALESCE(t.`is_clear`, 1) = 1'))).toBe(true)
  })

  it('keeps a logged zero out of the map writes when a zero rule is present', async () => {
    const { conn, calls } = scripted({})
    await run(conn, [audit({ orphan_policy: 'clear' })], {
      rules: [{ action: 'keep', notes: 'zero', when_value: 'zero' }],
    })
    expect(calls.some((call) => call.sql.includes('c.`resource_id` <> 0'))).toBe(true)
  })

  it('stops on an orphan with no policy and on one past the ceiling', async () => {
    await expect(run(scripted({ orphans: 1 }).conn, [audit()])).rejects.toThrow(/count=1/)
    await expect(
      run(scripted({ orphans: 1001 }).conn, [audit({ orphan_policy: 'clear' })], {
        source: 'prod-clone',
      }),
    ).rejects.toThrow(/count=1001/)
  })

  it('stops when a live, unpermuted parent has no id map, but not once the unlisted map is loaded', async () => {
    const schema = schemaOf(['org'])
    await expect(
      run(scripted({ missing: [{ domain: 'org', orphan_count: 1 }] }).conn, [audit()], { schema }),
    ).rejects.toThrow(/empty id map audit_log.resource_id/)
    await expect(
      run(
        scripted({
          missing: [{ domain: 'audit_unlisted', orphan_count: 1 }],
          loaded: { audit_unlisted: 2 },
        }).conn,
        [audit()],
        { schema: schemaOf(['audit_unlisted']) },
      ),
    ).resolves.toEqual([])
  })

  it('refuses to clear a required column before any write', async () => {
    const { conn, calls } = scripted({ cleared: 1 })
    await expect(
      run(conn, [audit({ orphan_policy: 'clear' })], {
        schema: schemaOf([], [{ table: 'audit_log', column: 'resource_id' }]),
      }),
    ).rejects.toThrow(/clear on required column audit_log.resource_id/)
    expect(writes(calls)).toEqual([])
  })
})
